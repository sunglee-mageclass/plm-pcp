/**
 * corvo T2 — `src/lib/corvo/prefs.ts`: codificação PURA do que o corvo lembra por usuário (silenciar + destino escolhido por card).
 * Quem grava/lê no banco é o `useUserPref("ui", "corvo", …)` da T5; aqui só a conta sobre o `string[]`.
 */
import { describe, expect, it } from "vitest";
import { MAX_DESTINOS_LEMBRADOS, PREF_DESTINOS, PREF_SILENCIO, gravarDestinoLembrado, lerDestinoLembrado } from "@/lib/corvo/prefs";

describe("prefs do corvo — constantes", () => {
  it("chaves literais (a T5 e o banco dependem delas) e teto de 50", () => {
    expect(PREF_SILENCIO).toEqual({ screen: "corvo", key: "silenciado" });
    expect(PREF_DESTINOS).toEqual({ screen: "corvo", key: "destinos" });
    expect(MAX_DESTINOS_LEMBRADOS).toBe(50);
  });
});

describe("lerDestinoLembrado [RF-4]", () => {
  const validos = ["prova", "aprovado", "stand_by"];

  it("sem entrada para o card → null", () => {
    expect(lerDestinoLembrado([], "m1", "a", validos)).toBeNull();
    expect(lerDestinoLembrado(["m2|prova|a"], "m1", "a", validos)).toBeNull();
  });

  it("com entrada válida (mesmo status, destino na lista) → o destino", () => {
    expect(lerDestinoLembrado(["m2|aprovado|a", "m1|prova|a"], "m1", "a", validos)).toBe("prova");
  });

  it("o status efetivo mudou desde a escolha → null (a escolha é do momento em que ela foi feita)", () => {
    expect(lerDestinoLembrado(["m1|prova|a"], "m1", "b", validos)).toBeNull();
    expect(lerDestinoLembrado(["m1|prova|a"], "m1", null, validos)).toBeNull();
  });

  it("status null na escolha e null agora → vale (null fica codificado como vazio)", () => {
    expect(lerDestinoLembrado(["m1|prova|"], "m1", null, validos)).toBe("prova");
    expect(lerDestinoLembrado(["m1|prova|"], "m1", "a", validos)).toBeNull();
  });

  it("o destino lembrado não está mais entre os destinos válidos → null", () => {
    expect(lerDestinoLembrado(["m1|extinto|a"], "m1", "a", validos)).toBeNull();
    expect(lerDestinoLembrado(["m1|prova|a"], "m1", "a", [])).toBeNull();
  });

  it("entrada quebrada é ignorada (não derruba, não casa)", () => {
    for (const ruim of ["", "m1", "m1|prova", "m1|prova|a|extra", "|prova|a", "m1||a", "||", "lixo sem barra"]) {
      expect(lerDestinoLembrado([ruim], "m1", "a", validos), JSON.stringify(ruim)).toBeNull();
    }
    // quebrada ao lado de uma boa: a boa vale
    expect(lerDestinoLembrado(["m1|prova", "m1|aprovado|a"], "m1", "a", validos)).toBe("aprovado");
  });

  it("mais de uma entrada do mesmo card (não deveria): vale a mais recente (a última)", () => {
    expect(lerDestinoLembrado(["m1|prova|a", "m1|aprovado|a"], "m1", "a", validos)).toBe("aprovado");
  });
});

describe("gravarDestinoLembrado", () => {
  it("acrescenta a escolha no fim", () => {
    expect(gravarDestinoLembrado([], "m1", "prova", "a")).toEqual(["m1|prova|a"]);
    expect(gravarDestinoLembrado(["m2|aprovado|b"], "m1", "prova", "a")).toEqual(["m2|aprovado|b", "m1|prova|a"]);
  });

  it("substitui a entrada do card, mantém as outras e põe a nova no fim (a mais recente)", () => {
    const v = ["m1|prova|a", "m2|aprovado|b", "m3|stand_by|c"];
    expect(gravarDestinoLembrado(v, "m1", "aprovado", "b")).toEqual(["m2|aprovado|b", "m3|stand_by|c", "m1|aprovado|b"]);
  });

  it("destino null só REMOVE a entrada do card", () => {
    expect(gravarDestinoLembrado(["m1|prova|a", "m2|x|b"], "m1", null, "a")).toEqual(["m2|x|b"]);
    expect(gravarDestinoLembrado(["m2|x|b"], "m1", null, "a")).toEqual(["m2|x|b"]);
  });

  it("status null vira vazio e volta como null na leitura", () => {
    const v = gravarDestinoLembrado([], "m1", "prova", null);
    expect(v).toEqual(["m1|prova|"]);
    expect(lerDestinoLembrado(v, "m1", null, ["prova"])).toBe("prova");
  });

  it("corta em 50: ficam as MAIS RECENTES (as do fim)", () => {
    let v: string[] = [];
    for (let i = 0; i < 60; i++) v = gravarDestinoLembrado(v, `m${i}`, "prova", "a");
    expect(v).toHaveLength(MAX_DESTINOS_LEMBRADOS);
    expect(v[0]).toBe("m10|prova|a");
    expect(v[49]).toBe("m59|prova|a");
    // regravar um card antigo traz ele para o fim e não passa de 50
    v = gravarDestinoLembrado(v, "m20", "aprovado", "a");
    expect(v).toHaveLength(MAX_DESTINOS_LEMBRADOS);
    expect(v[49]).toBe("m20|aprovado|a");
    expect(v.filter((x) => x.startsWith("m20|"))).toHaveLength(1);
  });

  it("não muta o array de entrada", () => {
    const v = Object.freeze(["m1|prova|a"]) as unknown as string[];
    expect(() => gravarDestinoLembrado(v, "m1", "x", "a")).not.toThrow();
    expect(v).toEqual(["m1|prova|a"]);
  });

  it("o separador `|` dentro de um id/destino não corrompe a lista: a escolha não é gravada (só remove a antiga)", () => {
    expect(gravarDestinoLembrado(["m1|prova|a"], "m1", "a|b", "a")).toEqual([]);
    expect(gravarDestinoLembrado([], "m|1", "prova", "a")).toEqual([]);
    expect(gravarDestinoLembrado([], "m1", "prova", "a|b")).toEqual([]);
  });
});
