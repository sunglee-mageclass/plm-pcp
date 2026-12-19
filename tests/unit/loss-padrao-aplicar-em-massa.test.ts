// loss-geral T9 (revisão, I1) — "Aplicar tecido/forro em massa" segue a MESMA regra de trocar o artigo num bloco já preenchido:
// se o Tecido 1 / Forro 1 do card JÁ tem material, o loss dele FICA (o que está no banco/rascunho do card — nunca 0, nunca o padrão);
// o material só nasce com o % Loss padrão quando a linha não existia ou estava sem material (sem artigo e sem loss digitado).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { lossDoMaterialAplicado, materiaisComAplicado } from "@/lib/plan-tecido/aplicar-em-massa";
import type { PtMaterial, PtVariante } from "@/lib/plan-tecido/types";

const ler = (p: string) => readFileSync(process.cwd() + "/" + p, "utf8");
const PADRAO = 5;

const variante = (id: string): PtVariante => ({ variante_tecido_id: id, ordem: 1, multiplicador: 1, grades: {}, grade_total: 0 } as PtVariante);
const material = (p: Partial<PtMaterial>): PtMaterial => ({
  artigo_id: "velho", tipo: "tecido", numero: 1, consumo: 1.2, loss_percent: 0, ordem: 0, variantes: [], ...p,
});
/** O que o formulário "Aplicar tecido" monta: artigo novo, 2 cores, loss = o padrão (FormAplicarTecido). */
const aplicado = (p: Partial<PtMaterial> = {}): PtMaterial => ({
  artigo_id: "novo", tipo: "tecido", numero: 1, consumo: 0, loss_percent: PADRAO, ordem: 0, variantes: [variante("c1"), variante("c2")], ...p,
});
const t1 = (ms: PtMaterial[]) => ms.find((m) => m.tipo === "tecido" && m.numero === 1)!;
const f1 = (ms: PtMaterial[]) => ms.find((m) => m.tipo === "forro" && m.numero === 1)!;

describe("lossDoMaterialAplicado — o loss do material que o 'Aplicar em massa' põe na vaga", () => {
  it("vaga JÁ com material (artigo escolhido): o loss dele fica — 8 continua 8, com padrão 5", () => {
    expect(lossDoMaterialAplicado({ artigo_id: "velho", loss_percent: 8 }, PADRAO)).toBe(8);
  });
  it("vaga com material e loss 0 gravado: continua 0 (0 digitado nunca vira padrão)", () => {
    expect(lossDoMaterialAplicado({ artigo_id: "velho", loss_percent: 0 }, PADRAO)).toBe(0);
  });
  it("sem Tecido 1 / Forro 1 na vaga: nasce com o padrão", () => {
    expect(lossDoMaterialAplicado(undefined, PADRAO)).toBe(PADRAO);
  });
  it("linha que existia SEM material (sem artigo, loss 0): nasce com o padrão", () => {
    expect(lossDoMaterialAplicado({ artigo_id: null, loss_percent: 0 }, PADRAO)).toBe(PADRAO);
  });
  it("linha sem artigo mas com loss já digitado (ou nascido com o padrão): fica o que está", () => {
    expect(lossDoMaterialAplicado({ artigo_id: null, loss_percent: 3 }, PADRAO)).toBe(3);
  });
  it("loss do banco chegando como texto/nulo não vira NaN", () => {
    expect(lossDoMaterialAplicado({ artigo_id: "velho", loss_percent: "7.5" as unknown as number }, PADRAO)).toBe(7.5);
    expect(lossDoMaterialAplicado({ artigo_id: "velho", loss_percent: null as unknown as number }, PADRAO)).toBe(0);
  });
  it("sem padrão conhecido (0) numa vaga vazia: 0, como antes", () => {
    expect(lossDoMaterialAplicado(undefined, 0)).toBe(0);
  });
});

describe("materiaisComAplicado — troca o Tecido 1 / Forro 1 da vaga e decide o loss", () => {
  it("card com loss 8 e padrão 5 → o novo artigo entra com 8 (e as cores do formulário)", () => {
    const antes = [material({ artigo_id: "velho", loss_percent: 8 })];
    const depois = materiaisComAplicado(antes, aplicado());
    expect(t1(depois)).toMatchObject({ artigo_id: "novo", loss_percent: 8 });
    expect(t1(depois).variantes.map((v) => v.variante_tecido_id)).toEqual(["c1", "c2"]);
  });
  it("mais de uma cor no material que já existia: o loss continua sendo o do material (8), não 0", () => {
    const antes = [material({ artigo_id: "velho", loss_percent: 8, variantes: [variante("a"), variante("b"), variante("c")] })];
    expect(t1(materiaisComAplicado(antes, aplicado())).loss_percent).toBe(8);
  });
  it("card SEM tecido → nasce com o padrão (5)", () => {
    expect(t1(materiaisComAplicado([], aplicado())).loss_percent).toBe(5);
  });
  it("lote misturado (mesmo material aplicado a 4 vagas): cada vaga decide pelo SEU Tecido 1", () => {
    const aplicar = aplicado();
    const vagas: PtMaterial[][] = [
      [material({ loss_percent: 8 })], // já tinha, 8
      [], // sem tecido
      [material({ artigo_id: null, loss_percent: 0, variantes: [] })], // linha sem material
      [material({ loss_percent: 0 })], // já tinha, 0 gravado
    ];
    expect(vagas.map((ms) => t1(materiaisComAplicado(ms, aplicar)).loss_percent)).toEqual([8, 5, 5, 0]);
    // o material do formulário não é alterado por nenhuma vaga (cada uma recebe a SUA cópia)
    expect(aplicar.loss_percent).toBe(5);
  });
  it("forro: olha o Forro 1 da vaga, não o Tecido 1 — vaga com tecido (8) e sem forro → forro nasce com o padrão", () => {
    const aplicarForro = aplicado({ tipo: "forro", artigo_id: "forro-novo" });
    const semForro = materiaisComAplicado([material({ loss_percent: 8 })], aplicarForro);
    expect(f1(semForro)).toMatchObject({ artigo_id: "forro-novo", loss_percent: 5 });
    expect(t1(semForro).loss_percent).toBe(8); // o Tecido 1 não mexe
    const comForro = materiaisComAplicado([material({ loss_percent: 8 }), material({ tipo: "forro", artigo_id: "f-velho", loss_percent: 3 })], aplicarForro);
    expect(f1(comForro)).toMatchObject({ artigo_id: "forro-novo", loss_percent: 3 });
  });
  it("só o Tecido 1 / Forro 1 é substituído: Tecido 2 e a ordem (tecido na frente, forro atrás) ficam como estavam", () => {
    const t2 = material({ numero: 2, artigo_id: "t2", loss_percent: 9 });
    const depoisT = materiaisComAplicado([t2, material({ loss_percent: 8 })], aplicado());
    expect(depoisT.map((m) => [m.tipo, m.numero, m.artigo_id, m.loss_percent])).toEqual([["tecido", 1, "novo", 8], ["tecido", 2, "t2", 9]]);
    const depoisF = materiaisComAplicado([material({ loss_percent: 8 })], aplicado({ tipo: "forro", artigo_id: "f" }));
    expect(depoisF.map((m) => m.tipo)).toEqual(["tecido", "forro"]);
  });
  it("a lista original não é mutada", () => {
    const antes = [material({ loss_percent: 8 })];
    const copia = structuredClone(antes);
    materiaisComAplicado(antes, aplicado());
    expect(antes).toEqual(copia);
  });
});

describe("ligação no Plan. Tecido", () => {
  it("`aplicarTecidoEmMassa` usa a regra (a vaga decide o loss) e o formulário segue montando o material com o padrão", () => {
    const sheet = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");
    const fn = sheet.slice(sheet.indexOf("function aplicarTecidoEmMassa"), sheet.indexOf("const catTecidoNome"));
    expect(fn).toContain("materiaisComAplicado(slot.materiais, material)");
    expect(fn).not.toMatch(/slot\.materiais\.filter/); // a troca saiu do componente (o loss é decidido na lib, com teste)
    expect(sheet).toContain("loss_percent: lossInicial(lossPadrao)"); // o do formulário = o que a vaga vazia recebe
  });
});
