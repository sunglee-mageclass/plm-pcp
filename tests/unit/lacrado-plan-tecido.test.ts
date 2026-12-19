// Lacrado (dez/2026) × Plan. Tecido: funções PURAS. Produto lacrado trava SÓ a grade (pç por cor, tamanhos, distribuição, proporção e as cores do
// Tecido 1 que têm grade); tecido, forro, consumo, preço e status seguem editáveis. O banco (gatilho de `modelo_grades`) recusa o resto; aqui é o espelho.
import { describe, it, expect } from "vitest";
import {
  motivoCorTecido1Pt, motivoRemoverCoresPt, restaurarGradeLacrada, restaurarGradeLacradaNaArvore, lacradosNovos,
} from "@/lib/plan-tecido/grade-lacrada";
import { textoGradeDesfeitaPeloLacre } from "@/lib/lacrado-telas";
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "@/lib/plan-tecido/types";

const cor = (n: number, pc: number, over: Partial<PtVariante> = {}): PtVariante => ({
  variante_tecido_id: `vt${n}`, ordem: n, multiplicador: 1, grade_total: pc, grades: pc > 0 ? { "38|P": pc } : {}, label: `Cor ${n}`, cor_nome: `Cor ${n}`, ...over,
});
const t1 = (variantes: PtVariante[], over: Partial<PtMaterial> = {}): PtMaterial => ({
  id: "m1", tipo: "tecido", numero: 1, artigo_id: "art1", consumo: 1.4, loss_percent: 0, ordem: 0, variantes, ...over,
});
const slot = (variantes: PtVariante[], over: Partial<PtSlot> = {}, matOver: Partial<PtMaterial> = {}): PtSlot => ({
  id: "s1", modelo_id: "m1", nome: "Vestido X", proporcoes: { "38|P": 1 }, materiais: [t1(variantes, matOver)], ...over,
});

describe("motivo de tirar cor do Tecido 1 (a MESMA regra de motivoCorLacrada)", () => {
  it("cor com peça = grade; sem peça antes de cor com peça = ordem; sem peça depois da última com peça = livre", () => {
    const m = t1([cor(1, 10), cor(2, 0), cor(3, 20), cor(4, 0)]);
    expect(motivoCorTecido1Pt(m, m.variantes[0])).toBe("grade");
    expect(motivoCorTecido1Pt(m, m.variantes[1])).toBe("ordem");
    expect(motivoCorTecido1Pt(m, m.variantes[2])).toBe("grade");
    expect(motivoCorTecido1Pt(m, m.variantes[3])).toBeNull();
  });
  it("só vale para o Tecido 1; forro e Tecido 2 nunca travam", () => {
    const forro = t1([cor(1, 10)], { tipo: "forro", numero: 1 });
    const t2 = t1([cor(1, 10)], { numero: 2 });
    expect(motivoCorTecido1Pt(forro, forro.variantes[0])).toBeNull();
    expect(motivoCorTecido1Pt(t2, t2.variantes[0])).toBeNull();
  });
  it("cor nova do rascunho (ordem 0, sem posição no card) pode sair", () => {
    const m = t1([cor(1, 10), cor(0, 0, { variante_tecido_id: "novo" })]);
    expect(motivoCorTecido1Pt(m, m.variantes[1])).toBeNull();
  });
  it("tirar várias de uma vez: grade vence ordem; nenhuma com motivo = livre", () => {
    const m = t1([cor(1, 10), cor(2, 0), cor(3, 20)]);
    expect(motivoRemoverCoresPt(m, [m.variantes[1], m.variantes[2]])).toBe("grade");
    expect(motivoRemoverCoresPt(m, [m.variantes[1]])).toBe("ordem");
    const sob = t1([cor(1, 10), cor(2, 0), cor(3, 0)]);
    expect(motivoRemoverCoresPt(sob, [sob.variantes[1], sob.variantes[2]])).toBeNull();
    expect(motivoRemoverCoresPt(sob, [])).toBeNull();
  });
});

describe("restaurarGradeLacrada: só a grade volta ao valor do servidor, o resto da edição fica", () => {
  const servidor = () => slot([cor(1, 10), cor(2, 20)], { proporcoes: { "38|P": 1, "40|M": 2 } });

  it("sem diferença nenhuma: devolve o MESMO objeto e mudou=false", () => {
    const s = servidor();
    const r = restaurarGradeLacrada(servidor(), s);
    expect(r.mudou).toBe(false);
    const mesmo = servidor();
    expect(restaurarGradeLacrada(mesmo, s).slot).toBe(mesmo);
  });

  it("pç e tamanhos da cor voltam; consumo, tecido e nome editados ficam", () => {
    const rascunho = slot([cor(1, 99), cor(2, 20)], { nome: "Vestido Y", proporcoes: { "38|P": 1, "40|M": 2 } }, { consumo: 2.5, artigo_id: "art9" });
    const r = restaurarGradeLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    const m = r.slot.materiais[0];
    expect(m.variantes[0].grade_total).toBe(10);
    expect(m.variantes[0].grades).toEqual({ "38|P": 10 });
    expect(m.consumo).toBe(2.5);
    expect(m.artigo_id).toBe("art9");
    expect(r.slot.nome).toBe("Vestido Y");
  });

  it("proporção do card volta; a ausência de tamanho conta como zero (não é diferença)", () => {
    const rascunho = slot([cor(1, 10), cor(2, 20)], { proporcoes: { "38|P": 5 } });
    const r = restaurarGradeLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    expect(r.slot.proporcoes).toEqual({ "38|P": 1, "40|M": 2 });
    const igual = slot([cor(1, 10), cor(2, 20)], { proporcoes: { "38|P": 1, "40|M": 2, "42|G": 0 } });
    expect(restaurarGradeLacrada(igual, servidor()).mudou).toBe(false);
  });

  it("distribuição por loja digitada some; a do servidor volta", () => {
    const dist = { l1: { base: "plano", grades: { "38|P": 10 }, manuais: [] } } as any;
    const sv = slot([cor(1, 10, { distribuicao: dist }), cor(2, 20)]);
    const rascunho = slot([cor(1, 10, { distribuicao: { l2: { base: "plano", grades: { "38|P": 10 }, manuais: [] } } as any }), cor(2, 20)]);
    const r = restaurarGradeLacrada(rascunho, sv);
    expect(r.mudou).toBe(true);
    expect(r.slot.materiais[0].variantes[0].distribuicao).toEqual(dist);
  });

  it("cor com peça ocultada no rascunho volta com as peças e desocultada", () => {
    const rascunho = slot([cor(1, 0, { oculta: true, grades: {} }), cor(2, 20)]);
    const r = restaurarGradeLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    const c1 = r.slot.materiais[0].variantes[0];
    expect(c1.grade_total).toBe(10);
    expect(c1.oculta).toBeFalsy();
  });

  it("cor com peça REMOVIDA do rascunho volta, na posição de antes", () => {
    const rascunho = slot([cor(1, 10)]);
    const r = restaurarGradeLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    expect(r.slot.materiais[0].variantes.map((v) => [v.ordem, v.grade_total])).toEqual([[1, 10], [2, 20]]);
  });

  it("cor SEM peça removida antes de cor com peça (ordem) volta e a numeração do card é a de antes", () => {
    const sv = slot([cor(1, 10), cor(2, 0), cor(3, 30)]);
    // o rascunho tirou a cor 2 e renumerou: a cor 3 virou ordem 2
    const rascunho = slot([cor(1, 10), cor(3, 30, { ordem: 2 })]);
    const r = restaurarGradeLacrada(rascunho, sv);
    expect(r.mudou).toBe(true);
    const vs = r.slot.materiais[0].variantes;
    expect(vs.map((v) => [v.variante_tecido_id, v.ordem])).toEqual([["vt1", 1], ["vt2", 2], ["vt3", 3]]);
    expect(vs[2].grade_total).toBe(30);
  });

  it("cor SEM peça removida DEPOIS da última com peça continua removida (é permitido)", () => {
    const sv = slot([cor(1, 10), cor(2, 0)]);
    const rascunho = slot([cor(1, 10)]);
    const r = restaurarGradeLacrada(rascunho, sv);
    expect(r.mudou).toBe(false);
    expect(r.slot.materiais[0].variantes).toHaveLength(1);
  });

  it("cor nova no rascunho não pode ter peça: fica sem; a cor nova sem peça continua", () => {
    const rascunho = slot([cor(1, 10), cor(2, 20), cor(3, 50, { variante_tecido_id: "nova" })]);
    const r = restaurarGradeLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    const nova = r.slot.materiais[0].variantes.find((v) => v.variante_tecido_id === "nova")!;
    expect(nova.grade_total).toBe(0);
    expect(nova.grades).toEqual({});
    const semPeca = slot([cor(1, 10), cor(2, 20), cor(3, 0, { variante_tecido_id: "nova" })], { proporcoes: { "38|P": 1, "40|M": 2 } });
    expect(restaurarGradeLacrada(semPeca, servidor()).mudou).toBe(false);
  });

  it("troca de tecido que remapeia a cor (outro variante_tecido_id, mesma posição) NÃO é mudança de grade", () => {
    const rascunho = slot([cor(1, 10, { variante_tecido_id: "outro1" }), cor(2, 20, { variante_tecido_id: "outro2" })], { proporcoes: { "38|P": 1, "40|M": 2 } }, { artigo_id: "art9" });
    const r = restaurarGradeLacrada(rascunho, servidor());
    expect(r.mudou).toBe(false);
    expect(r.slot.materiais[0].variantes.map((v) => v.variante_tecido_id)).toEqual(["outro1", "outro2"]);
  });

  it("bloco do Tecido 1 apagado do rascunho volta inteiro quando tem grade", () => {
    const rascunho = slot([], {}, {});
    rascunho.materiais = [];
    const r = restaurarGradeLacrada(rascunho, servidor());
    expect(r.mudou).toBe(true);
    expect(r.slot.materiais).toHaveLength(1);
    expect(r.slot.materiais[0].variantes.map((v) => v.grade_total)).toEqual([10, 20]);
  });

  it("forro, Tecido 2 e outros blocos não são tocados", () => {
    const forro: PtMaterial = { id: "m2", tipo: "forro", numero: 1, artigo_id: "f1", consumo: 1, loss_percent: 0, ordem: 1, variantes: [cor(1, 99, { variante_tecido_id: "fv1" })] };
    const rascunho = slot([cor(1, 55), cor(2, 20)]);
    rascunho.materiais = [rascunho.materiais[0], forro];
    const r = restaurarGradeLacrada(rascunho, servidor());
    expect(r.slot.materiais[1]).toBe(forro);
  });
});

describe("restaurarGradeLacradaNaArvore e lacradosNovos", () => {
  const arvore = (slots: PtSlot[]): PtArvore => ({ colecao_id: "c1", subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots }] }] });

  it("só mexe nos cards lacrados (por modelo_id); os outros ficam como estão", () => {
    const sv = arvore([slot([cor(1, 10)], { id: "a", modelo_id: "ma" }), slot([cor(1, 10)], { id: "b", modelo_id: "mb" })]);
    const ras = arvore([slot([cor(1, 99)], { id: "a", modelo_id: "ma", nome: "A" }), slot([cor(1, 99)], { id: "b", modelo_id: "mb", nome: "B" })]);
    const r = restaurarGradeLacradaNaArvore(ras, sv, new Set(["ma"]));
    expect(r.restaurados.map((s) => s.id)).toEqual(["a"]);
    const slots = r.arvore.subcolecoes[0].linhas[0].slots;
    expect(slots[0].materiais[0].variantes[0].grade_total).toBe(10);
    expect(slots[1].materiais[0].variantes[0].grade_total).toBe(99);
    expect(slots[1]).toBe(ras.subcolecoes[0].linhas[0].slots[1]);
  });

  it("sem nada a restaurar devolve a MESMA árvore", () => {
    const sv = arvore([slot([cor(1, 10)], { id: "a", modelo_id: "ma" })]);
    const ras = arvore([slot([cor(1, 10)], { id: "a", modelo_id: "ma" })]);
    expect(restaurarGradeLacradaNaArvore(ras, sv, new Set(["ma"])).arvore).toBe(ras);
    expect(restaurarGradeLacradaNaArvore(ras, sv, new Set()).arvore).toBe(ras);
  });

  it("vaga que não está no servidor (criada agora) é ignorada", () => {
    const sv = arvore([]);
    const ras = arvore([slot([cor(1, 99)], { id: "a", modelo_id: "ma" })]);
    expect(restaurarGradeLacradaNaArvore(ras, sv, new Set(["ma"])).restaurados).toEqual([]);
  });

  it("lacradosNovos: 1ª leitura (sem retrato anterior) não conta; só quem ENTROU no conjunto", () => {
    expect(lacradosNovos(null, new Set(["a"]))).toEqual([]);
    expect(lacradosNovos(new Set(["a"]), new Set(["a", "b"]))).toEqual(["b"]);
    expect(lacradosNovos(new Set(["a", "b"]), new Set(["a"]))).toEqual([]);
  });
});

describe("texto do aviso quando o lacre chega e a grade volta", () => {
  it("com nome de quem fechou e do produto", () => {
    expect(textoGradeDesfeitaPeloLacre({ produto: "Vestido X", porNome: "Bia" })).toBe(
      "Vestido X foi lacrado por Bia: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.",
    );
  });
  it("lacrado antigo (sem nome) e produto sem nome", () => {
    expect(textoGradeDesfeitaPeloLacre({ produto: "Vestido X", porNome: null })).toBe(
      "Vestido X foi lacrado: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.",
    );
    expect(textoGradeDesfeitaPeloLacre({ produto: null, porNome: "Bia" })).toBe(
      "Este produto foi lacrado por Bia: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.",
    );
  });
});
