// @vitest-environment happy-dom
// NumberInput `keepEmpty` (loss-geral T5): onde VAZIO é diferente de 0 (a "a separar/enviar" da Explosão), apagar o texto repassa "" — e sem a
// prop o comportamento de sempre (vazio vira "0") fica como estava para todas as outras telas.
import { describe, it, expect, afterEach } from "vitest";
import { createElement } from "react";
import { NumberInput } from "@/components/shared/NumberInput";
import { montar, digitar } from "./_fix_hidratacao/dom-helpers";

let desmontar: (() => Promise<void>) | null = null;
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

async function abrir(keepEmpty: boolean, value: number | string) {
  const recebidos: string[] = [];
  const m = await montar(createElement(NumberInput, { keepEmpty, value, onChange: (e) => recebidos.push(e.target.value) }));
  desmontar = m.desmontar;
  return { campo: m.container.querySelector("input")!, recebidos };
}

describe("NumberInput keepEmpty", () => {
  it("com keepEmpty: apagar o texto (ou só '-' / '.') repassa '' e um número repassa o número normalizado", async () => {
    const { campo, recebidos } = await abrir(true, 5);
    await digitar(campo, "");
    await digitar(campo, "-");
    await digitar(campo, ".");
    await digitar(campo, "0");
    await digitar(campo, "12,5");
    expect(recebidos).toEqual(["", "", "", "0", "12.5"]);
  });

  it("sem keepEmpty (as outras telas): apagar o texto continua repassando '0'", async () => {
    const { campo, recebidos } = await abrir(false, 5);
    await digitar(campo, "");
    await digitar(campo, "-");
    expect(recebidos).toEqual(["0", "0"]);
  });

  it("valor '' aparece em branco; 0 aparece '0,00' (sem blankZero, 0 não some)", async () => {
    expect((await abrir(true, "")).campo.value).toBe("");
    await desmontar?.();
    expect((await abrir(true, 0)).campo.value).toBe("0,00");
  });
});
