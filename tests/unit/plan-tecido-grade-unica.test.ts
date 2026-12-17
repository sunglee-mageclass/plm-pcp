// @vitest-environment happy-dom
// E1 T8 — Plan. Tecido edita a grade pela CONTA ÚNICA (desenho 5.1/5.2/5.3; Rulings 25 e 26; P2 = A; P3 = B):
//  - mudar o pç de uma cor ou a proporção do card REFAZ os tamanhos (fim do "104 × 1044");
//  - 0 pç = o mesmo efeito do "x": cor "não usada" (tamanhos vazios; a cor FICA na vaga, apagadinha e editável);
//  - promover a cor "do grupo" nasce LIMPA (só identidade + pç; nada de grades/distribuição/atende do vizinho);
//  - Tecido 1 = bloco `tecido` nº 1 pelo `numero` do BOM, não pela ordem de chegada (VESTIDO CLEO);
//  - distribuição por loja com `pc` (P1 = A): a linha que o banco refez (`_e1_dist_refazer`) atravessa a tela sem mudar, caso a caso.
import { describe, it, expect, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GRADE_6, CASOS_DIST_REFAZER } from "../fixtures/grade-unica-casos";
import { comPc, comProporcao, promoverLimpa, naoUsada, foraDaProporcaoDaCor, estadoDaCorPt } from "@/lib/plan-tecido/grade-cor";
import { ocultarNoMaterial } from "@/lib/plan-tecido/oculta";
import { destrincharGrade } from "@/lib/grade-proporcao";
import { somaTamanhosDivergente, tecido1Do, artigosTec1DoGrupo } from "@/lib/plan-tecido/calc";
import { slotDeModeloReal, type ModeloReal } from "@/lib/plan-tecido/engine";
import { normalizarSlotDistribuicao } from "@/lib/plan-tecido/atendimento";
import {
  definirBase, definirCelula, linhaVista, normalizarDistribuicao, recalcularLinha, tamanhosDoTipo, totaisDaDistribuicao,
  type Distribuicao,
} from "@/lib/distribuicao-produto";
import type { PtMaterial, PtSlot, PtVariante } from "@/lib/plan-tecido/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// O MaterialBlock lê o cadastro por react-query: o mock devolve sempre "nada" (data: []), sem rede.
vi.mock("@/integrations/supabase/client", () => {
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null }) : () => cadeia),
    apply: () => cadeia,
  });
  return { supabase: { from: () => cadeia, rpc: () => cadeia } };
});

const GRADE = GRADE_6;
/** 1-2-3-3-0-0 (a proporção do exemplo do dono, BLUSA MARIENE). */
const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const CTX = { proporcoes: P1233 as Record<string, number>, tamanho_tipo: "letra" as const };
const soma = (g: Record<string, number> | undefined) => Object.values(g ?? {}).reduce((s, x) => s + (Number(x) || 0), 0);
const emOrdem = (g: Record<string, number>) => GRADE.map((t) => g[t]);

const cor = (o: Partial<PtVariante> = {}): PtVariante => ({
  variante_tecido_id: "vt-azul", cor_id: "c-azul", cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {}, grade_total: 0, label: "Azul", cor_nome: "Azul", ...o,
});

describe("comPc — o pç novo refaz os tamanhos pela conta única", () => {
  it("pç 1044 → 104 refaz os tamanhos (fim do 104 × 1044)", () => {
    const antes = comPc(cor(), 1044, CTX, GRADE);
    expect(antes.grade_total).toBe(1044);
    expect(soma(antes.grades)).toBe(1044);
    const depois = comPc(antes, 104, CTX, GRADE);
    expect(depois.grade_total).toBe(104);
    // §13.1 (delta da sobra, 16/dez): a sobra pela proporção NÃO é repartida — 104 em 1-2-3-3 (Σ 9) = 11×(1,2,3,3) = 99 e sobram 5 (104 mod 9); o total digitado fica 104. O bug do "104 × 1044" era os tamanhos
    // ficarem somando 1044 (a grade do pç ANTIGO): agora eles seguem o pç novo e a diferença para o total é a SOBRA, dita em vermelho (`estadoDaCorPt`), não um aviso de "tamanhos somam".
    expect(emOrdem(depois.grades)).toEqual([11, 22, 33, 33, 0, 0]);
    expect(soma(depois.grades)).toBe(99);
    expect(depois.grades).toEqual(destrincharGrade(104, P1233, GRADE, "letra"));
    expect(estadoDaCorPt(depois, CTX, GRADE)).toEqual({ tipo: "sobra", sobra: 5 });
  });

  it("proporção 1-2-3-3-0-0 + pç 74 → 8/16/24/24/0/0, total 74, sobram 2 (o exemplo do dono, §13.1)", () => {
    const r = comPc(cor(), 74, CTX, GRADE);
    expect(emOrdem(r.grades)).toEqual([8, 16, 24, 24, 0, 0]); // era 8/16/25/25 (maior resto) até 15/dez: a sobra NÃO é repartida
    expect(r.grade_total).toBe(74);
    expect(soma(r.grades)).toBe(72);
    expect(estadoDaCorPt(r, CTX, GRADE)).toEqual({ tipo: "sobra", sobra: 2 });
  });

  it("sem proporção divide igual no lado do 'Tamanho em'; Número usa o lado número", () => {
    const l = comPc(cor(), 12, { proporcoes: null, tamanho_tipo: "letra" }, GRADE);
    expect(soma(l.grades)).toBe(12);
    const n = comPc(cor(), 12, { proporcoes: {}, tamanho_tipo: "numero" }, GRADE);
    expect(emOrdem(n.grades)).toEqual(emOrdem(destrincharGrade(12, {}, GRADE, "numero")));
  });

  it("não mexe na identidade da cor nem nos campos que não são da grade (distribuição fica, id fica)", () => {
    const dist: Distribuicao = { L1: { base: 1, grades: { "34|PPP": 1 }, manuais: [] } };
    const r = comPc(cor({ id: "pv-1", multiplicador: 2, distribuicao: dist, label: "Azul · Marinho" }), 50, CTX, GRADE);
    expect(r).toMatchObject({ id: "pv-1", variante_tecido_id: "vt-azul", cor_id: "c-azul", multiplicador: 2, label: "Azul · Marinho", distribuicao: dist, grade_total: 50 });
  });

  it("pç inválido (NaN, negativo) = 0 = não usada; fracionário arredonda (o banco recebe integer)", () => {
    for (const lixo of [NaN, -5, 0, undefined as unknown as number]) expect(comPc(cor({ grade_total: 9, grades: { "34|PPP": 9 } }), lixo, CTX, GRADE)).toMatchObject({ grade_total: 0, grades: {} });
    expect(comPc(cor(), 10.4, CTX, GRADE).grade_total).toBe(10);
  });

  it("sem tamanhos da loja ainda (grade não carregou): total muda e tamanhos ficam vazios (sem aviso de soma)", () => {
    const r = comPc(cor(), 30, CTX, []);
    expect(r).toMatchObject({ grade_total: 30, grades: {} });
    expect(somaTamanhosDivergente(r)).toBeNull();
  });
});

describe("cor não usada (0 pç = o mesmo efeito do 'x'; D3/D4/P3 = B)", () => {
  it("0 pç = não usada, tamanhos vazios, cor fica na vaga", () => {
    const dist: Distribuicao = { L1: { base: 1, grades: { "34|PPP": 1 }, manuais: [] } };
    const usada = cor({ grade_total: 74, grades: destrincharGrade(74, P1233, GRADE, "letra"), distribuicao: dist });
    const outra = cor({ variante_tecido_id: "vt-verde", cor_id: "c-verde", label: "Verde", cor_nome: "Verde", ordem: 2, grade_total: 10, grades: destrincharGrade(10, P1233, GRADE, "letra") });
    const zerada = comPc(usada, 0, CTX, GRADE);
    expect(zerada).toMatchObject({ grade_total: 0, grades: {}, variante_tecido_id: "vt-azul", cor_id: "c-azul", label: "Azul" });
    expect("distribuicao" in zerada).toBe(false); // cor não usada não carrega distribuição por loja
    expect(naoUsada(zerada)).toBe(true);
    expect(naoUsada(usada)).toBe(false);
    // no material a cor SEGUE na lista (não é removida, não renumera as outras)
    const m: PtMaterial = { artigo_id: null, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, ordem: 0, variantes: [usada, outra] };
    const depois = { ...m, variantes: m.variantes.map((x) => (x === usada ? zerada : x)) };
    expect(depois.variantes.map((x) => [x.variante_tecido_id, x.ordem, x.grade_total])).toEqual([["vt-azul", 1, 0], ["vt-verde", 2, 10]]);
  });

  it("o 'x' (ocultar) e o 0 pç são o MESMO efeito sobre pç e tamanhos", () => {
    const usada = cor({ grade_total: 74, grades: destrincharGrade(74, P1233, GRADE, "letra") });
    const m: PtMaterial = { artigo_id: null, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, ordem: 0, variantes: [usada] };
    const x = ocultarNoMaterial(m, usada).variantes[0];
    const zero = comPc(usada, 0, CTX, GRADE);
    expect({ grade_total: x.grade_total, grades: x.grades }).toEqual({ grade_total: zero.grade_total, grades: zero.grades });
    expect(x.oculta).toBe(true);
    expect(naoUsada(x)).toBe(true);
  });

  it("pç > 0 numa cor não usada a devolve (com tamanhos pela conta única; a marca 'oculta' sai)", () => {
    const zerada = comPc(cor({ grade_total: 74, grades: destrincharGrade(74, P1233, GRADE, "letra") }), 0, CTX, GRADE);
    const volta = comPc(zerada, 40, CTX, GRADE);
    expect(volta.grade_total).toBe(40);
    expect(volta.grades).toEqual(destrincharGrade(40, P1233, GRADE, "letra"));
    expect(naoUsada(volta)).toBe(false);
    const oculta = comPc(cor({ oculta: true, grade_total: 0, grades: {} }), 12, CTX, GRADE);
    expect(oculta.oculta).toBe(false);
    expect(naoUsada(oculta)).toBe(false);
    // sem `oculta` no objeto de origem, nenhuma chave nova aparece (a normalização compara por igualdade)
    expect("oculta" in comPc(cor(), 12, CTX, GRADE)).toBe(false);
  });

  it("naoUsada = pç <= 0 OU oculta", () => {
    expect(naoUsada(cor({ grade_total: 0 }))).toBe(true);
    expect(naoUsada(cor({ grade_total: -3 }))).toBe(true);
    expect(naoUsada(cor({ grade_total: 5, oculta: true }))).toBe(true);
    expect(naoUsada(cor({ grade_total: 5 }))).toBe(false);
  });
});

describe("promoverLimpa — a cor do grupo nasce limpa", () => {
  const vizinha = cor({
    id: "pv-do-vizinho", variante_tecido_id: "vt-verde", variante_artigo_id: "art-1", cor_id: "c-verde", cor_apelido_id: "ap-1", label: "Verde - Musgo", cor_nome: "Verde", ordem: 7, multiplicador: 3,
    grades: { "34|PPP": 99 }, grade_total: 99, atende: ["plan:c-x|"], oculta: true,
    distribuicao: { L1: { base: 5, grades: { "34|PPP": 5 }, manuais: ["34|PPP"] } },
  });

  it("promover fantasma não leva grades/distribuição/atende do vizinho", () => {
    const p = promoverLimpa(vizinha, 30, CTX, GRADE);
    expect(p).toMatchObject({ variante_tecido_id: "vt-verde", variante_artigo_id: "art-1", cor_id: "c-verde", cor_apelido_id: "ap-1", label: "Verde - Musgo", cor_nome: "Verde", grade_total: 30 });
    expect(p.grades).toEqual(destrincharGrade(30, P1233, GRADE, "letra")); // tamanhos pela conta única, não os 99 do vizinho
    for (const k of ["id", "distribuicao", "atende", "oculta"]) expect(k in p, `não leva ${k}`).toBe(false);
    expect(p.multiplicador).toBe(1);
  });

  it("0 pç não promove nada de si mesmo (continua não usada, sem grades)", () => {
    const p = promoverLimpa(vizinha, 0, CTX, GRADE);
    expect(p).toMatchObject({ grade_total: 0, grades: {} });
  });
});

describe("comProporcao — mudar a proporção refaz os tamanhos das cores do Tecido 1", () => {
  const mat = (tipo: "tecido" | "forro", numero: number, vs: PtVariante[]): PtMaterial => ({ artigo_id: null, tipo, numero, consumo: 1, loss_percent: 0, ordem: 0, variantes: vs });
  const dist: Distribuicao = { L1: { base: 10, grades: { "34|PPP": 10, "36|PP": 10, "38|P": 10, "40|M": 10 }, manuais: [] } };
  const slot = (): PtSlot => ({
    id: "s1", modelo_id: "m1", proporcoes: P1233, tamanho_tipo: "letra",
    materiais: [
      mat("tecido", 1, [
        cor({ grade_total: 74, grades: { "34|PPP": 10, "36|PP": 10, "38|P": 27, "40|M": 27 } }), // fora da proporção (à mão)
        cor({ variante_tecido_id: "vt-v", cor_id: "c-v", label: "Verde", cor_nome: "Verde", ordem: 2, grade_total: 0, grades: {} }), // não usada
        cor({ variante_tecido_id: "vt-d", cor_id: "c-d", label: "Rosa", cor_nome: "Rosa", ordem: 3, grade_total: 40, grades: { "34|PPP": 10, "36|PP": 10, "38|P": 10, "40|M": 10 }, distribuicao: dist }),
      ]),
      mat("forro", 1, [cor({ variante_tecido_id: "vt-f", cor_id: "c-f", label: "Branco", cor_nome: "Branco", grade_total: 50, grades: { "34|PPP": 5 } })]),
    ],
  });
  const NOVA = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };

  it("refaz TODAS as cores do T1 com peças, não distribuídas; a distribuída, a não usada e o forro ficam", () => {
    const s = slot();
    const r = comProporcao(s, NOVA, GRADE);
    expect(r.proporcoes).toEqual(NOVA);
    const [azul, verde, rosa] = r.materiais[0].variantes;
    expect(azul.grades).toEqual(destrincharGrade(74, NOVA, GRADE, "letra"));
    expect(azul.grade_total).toBe(74);
    expect(verde).toBe(s.materiais[0].variantes[1]); // não usada: intocada
    expect(rosa).toBe(s.materiais[0].variantes[2]); // distribuída: a normalização da distribuição cuida (as células saem da proporção)
    expect(r.materiais[1]).toBe(s.materiais[1]); // forro não é do T1
  });

  it("mesma proporção (os pesos não mudaram) NÃO refaz: a grade feita à mão continua (desenho 5.1.3)", () => {
    const s = slot();
    const r = comProporcao(s, { ...P1233 }, GRADE);
    expect(r.materiais[0].variantes[0]).toBe(s.materiais[0].variantes[0]);
  });

  it("proporção que só muda em tamanho FORA do 'Tamanho em' ou da grade conta como mesma? não: compara os pesos da conta", () => {
    const s = slot();
    const r = comProporcao(s, { ...P1233, "42|G": 2 }, GRADE); // G passa a pesar 2 → conta muda
    expect(r.materiais[0].variantes[0].grades).toEqual(destrincharGrade(74, { ...P1233, "42|G": 2 }, GRADE, "letra"));
  });

  it("vaga sem Tecido 1 (só forro) ou sem materiais: devolve a proporção e mais nada", () => {
    const so: PtSlot = { id: "s", modelo_id: null, materiais: [mat("forro", 1, [cor({ grade_total: 5 })])] };
    const r = comProporcao(so, NOVA, GRADE);
    expect(r.proporcoes).toEqual(NOVA);
    expect(r.materiais).toBe(so.materiais);
  });
});

describe("foraDaProporcaoDaCor — o sinal âmbar do pç", () => {
  const fora = (v: PtVariante, ctx = CTX, tams = GRADE) => foraDaProporcaoDaCor(v, ctx, tams);
  it("grade à mão (10/20/30/31) fica fora; a conta única, não", () => {
    expect(fora(cor({ grade_total: 91, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 } }))).toBe(true);
    expect(fora(cor({ grade_total: 74, grades: destrincharGrade(74, P1233, GRADE, "letra") }))).toBe(false);
  });
  it("sem peças, sem tamanhos gravados ou sem grade da loja: nunca acende", () => {
    expect(fora(cor({ grade_total: 0, grades: {} }))).toBe(false);
    expect(fora(cor({ grade_total: 50, grades: {} }))).toBe(false);
    expect(fora(cor({ grade_total: 91, grades: { "34|PPP": 91 } }), CTX, [])).toBe(false);
  });
  it("cor distribuída: só acende com célula corrigida à mão (a soma das lojas arredonda cada loja por si — não é erro)", () => {
    const g = { "34|PPP": 12, "36|PP": 22, "38|P": 33, "40|M": 33 }; // 7/13/20/20 + 5/9/13/13: a soma NÃO é a conta única de 100 (11/22/34/33)
    const sem: Distribuicao = { A: { base: 6, pc: 60, grades: { "34|PPP": 7, "36|PP": 13, "38|P": 20, "40|M": 20 }, manuais: [] }, B: { base: 4, pc: 40, grades: { "34|PPP": 5, "36|PP": 9, "38|P": 13, "40|M": 13 }, manuais: [] } };
    expect(fora(cor({ grade_total: 100, grades: g, distribuicao: sem }))).toBe(false);
    const com: Distribuicao = { ...sem, B: { ...sem.B, manuais: ["34|PPP"] } };
    expect(fora(cor({ grade_total: 100, grades: g, distribuicao: com }))).toBe(true);
  });
});

describe("Tecido 1 = o bloco `tecido` nº 1 (Ruling 25)", () => {
  const mr = (materiais: ModeloReal["materiais"]): ModeloReal => ({
    id: "m-cleo", ref: null, nome: "VESTIDO CLEO", subcolecao: null, subcolecao_id: null, linha_id: null, categoria_id: null,
    proporcoes: P1233, tamanho_tipo: "letra", materiais, grade: { 1: { grades: { "34|PPP": 4 }, grade_total: 4 }, 2: { grades: { "34|PPP": 9 }, grade_total: 9 } },
  });
  const b = (tipo: "tecido" | "forro", numero: number, artigo: string, vts: string[]): ModeloReal["materiais"][number] => ({
    tipo, numero, artigo_id: artigo, consumo: 1, loss_percent: 0,
    variantes: vts.map((id, i) => ({ variante_tecido_id: id, ordem: i + 1, multiplicador: 1, cor_nome: id, label: id, cor_id: `c-${id}`, cor_apelido_id: null })),
  });

  it("Tecido 1 = numero 1 mesmo com o bloco nº2 chegando primeiro (VESTIDO CLEO)", () => {
    const s = slotDeModeloReal(mr([b("tecido", 2, "art-B", ["vB"]), b("tecido", 1, "art-A", ["vA1", "vA2"])]), 0);
    expect(s.materiais.map((m) => [m.tipo, m.numero, m.artigo_id])).toEqual([["tecido", 1, "art-A"], ["tecido", 2, "art-B"]]);
    // quem puxa a grade do card (por `ordem` do T1) é o nº 1 — não o bloco que chegou primeiro
    expect(s.materiais[0].variantes.map((v) => [v.variante_tecido_id, v.grade_total])).toEqual([["vA1", 4], ["vA2", 9]]);
    expect(s.materiais[1].variantes.map((v) => [v.variante_tecido_id, v.grade_total])).toEqual([["vB", 0]]); // T2 não herda a grade do T1
  });

  it("os blocos levam o `numero` do BOM (forro 2 sem forro 1 continua 'forro 2'); tecido antes de forro; ordem por número", () => {
    const s = slotDeModeloReal(mr([b("forro", 3, "art-F3", ["f3"]), b("tecido", 1, "art-A", ["vA"]), b("forro", 2, "art-F2", ["f2"])]), 0);
    expect(s.materiais.map((m) => `${m.tipo}${m.numero}`)).toEqual(["tecido1", "forro2", "forro3"]);
    expect(s.materiais.map((m) => m.ordem)).toEqual([0, 1, 2]);
  });

  it("sem tecido nº 1 no BOM (só o nº 2): ninguém vira Tecido 1 por chegar primeiro — nenhuma grade do T1 é puxada", () => {
    const s = slotDeModeloReal(mr([b("tecido", 2, "art-B", ["vB"])]), 0);
    expect(s.materiais.map((m) => [m.tipo, m.numero])).toEqual([["tecido", 2]]);
    expect(s.materiais[0].variantes[0].grade_total).toBe(0);
  });

  it("substitutos do mesmo (tipo, numero) continuam fundidos num bloco só, agora com o numero do BOM", () => {
    const s = slotDeModeloReal(mr([b("tecido", 1, "art-A", ["vA"]), b("tecido", 1, "art-A2", ["vA2"])]), 0);
    expect(s.materiais).toHaveLength(1);
    expect(s.materiais[0]).toMatchObject({ tipo: "tecido", numero: 1, artigo_id: "art-A", artigo_ids_extra: ["art-A2"] });
  });

  it("P2 = A: bloco de outro tipo (entretela) que chegue à tela é ignorado, nunca derruba", () => {
    const entre = { ...b("tecido", 1, "art-E", ["vE"]), tipo: "entretela" } as unknown as ModeloReal["materiais"][number];
    let s!: PtSlot;
    expect(() => { s = slotDeModeloReal(mr([entre, b("tecido", 1, "art-A", ["vA"])]), 0); }).not.toThrow();
    expect(s.materiais.map((m) => [m.tipo, m.numero, m.artigo_id])).toEqual([["tecido", 1, "art-A"]]);
  });

  it("tecido1Do: o tecido com artigo de MENOR numero (o nº 1 do BOM, não o que chegou antes); sem artigo nenhum, o nº 1 e depois o 1º tecido", () => {
    const m = (tipo: "tecido" | "forro", numero: number, artigo_id: string | null): PtMaterial => ({ artigo_id, tipo, numero, consumo: 0, loss_percent: 0, ordem: 0, variantes: [] });
    expect(tecido1Do([m("tecido", 2, "B"), m("tecido", 1, "A")])?.artigo_id).toBe("A"); // o nº 2 chegou antes (VESTIDO CLEO)
    expect(tecido1Do([m("tecido", 1, null), m("tecido", 2, "B")])?.numero).toBe(2); // nº 1 sem artigo: o nome/união seguem o tecido que tem artigo (como sempre)
    expect(tecido1Do([m("tecido", 3, null), m("tecido", 2, null)])?.numero).toBe(3); // nenhum com artigo e sem nº 1: o 1º tecido
    expect(tecido1Do([m("tecido", 2, null), m("tecido", 1, null)])?.numero).toBe(1); // nenhum com artigo: o nº 1
    expect(tecido1Do([m("forro", 1, "F"), m("tecido", 3, "C")])?.numero).toBe(3);
    expect(tecido1Do([m("forro", 1, "F")])).toBeUndefined();
    // os artigos do resumo do grupo seguem o mesmo critério (substitutos entram junto)
    const slot = (materiais: PtMaterial[]): PtSlot => ({ id: "s", modelo_id: "m", materiais });
    const t1 = { ...m("tecido", 1, "A"), artigo_ids_extra: ["A2"] };
    expect(artigosTec1DoGrupo([{ slot: slot([m("tecido", 2, "B"), t1]) }])).toEqual(["A", "A2"]);
  });
});

describe("distribuição por loja com `pc` (P1 = A, Ruling 26) — a tela entende o que o banco refaz", () => {
  it.each(CASOS_DIST_REFAZER)("linha com pc = SQL: $nome", (caso) => {
    const tipo = caso.tipo ?? null;
    const lista = tamanhosDoTipo(caso.tamanhos, tipo === "numero" ? "numero" : "letra");
    for (const [loja, linha] of Object.entries(caso.esperado)) {
      // (1) a linha que o banco devolveu atravessa a tela SEM mudar (abrir a coleção não suja a distribuição)
      expect(recalcularLinha(linha, caso.proporcoes, lista, caso.tamanhos, tipo), `recalcularLinha ${loja}`).toEqual(linha);
      // (2) a tela refaz as células SÓ do pç (o que o banco chama de conta única): mesmas células do banco
      const soPc = recalcularLinha({ base: linha.base, grades: {}, manuais: [], pc: linha.pc }, caso.proporcoes, lista, caso.tamanhos, tipo);
      expect(soPc.grades, `células de ${loja}`).toEqual(linha.grades);
      // (3) a vista da tabela mostra as células do banco (0 onde o banco não gravou) e o total da loja = pç
      const v = linhaVista(linha, caso.proporcoes, lista, caso.tamanhos, tipo);
      expect(Object.fromEntries(lista.map((t) => [t, v.celulas[t].valor])), `vista de ${loja}`).toEqual(Object.fromEntries(lista.map((t) => [t, linha.grades[t] ?? 0])));
      expect(v.total).toBe(linha.pc);
      expect(Object.values(v.celulas).every((c) => !c.manual)).toBe(true);
    }
    // (4) a distribuição inteira atravessa a normalização igual e o total da cor = o total do card
    const norm = normalizarDistribuicao(caso.esperado, caso.proporcoes, lista, caso.tamanhos, tipo);
    expect(norm).toEqual(caso.esperado);
    if (Object.keys(caso.esperado).length > 0) expect(totaisDaDistribuicao(norm).total).toBe(caso.total);
  });

  const prop = P1233;
  const lista = tamanhosDoTipo(GRADE, "letra");
  const comPcLinha: Distribuicao = { A: { base: 6, pc: 60, grades: { "34|PPP": 7, "36|PP": 13, "38|P": 20, "40|M": 20 }, manuais: [] } };

  it("digitar a Base apaga pc (volta ao modelo de antes: round(proporção × Base))", () => {
    const d = definirBase(comPcLinha, "A", 5, prop, lista, GRADE);
    expect("pc" in d.A).toBe(false);
    expect(d.A.base).toBe(5);
    expect(d.A.grades).toEqual({ "34|PPP": 5, "36|PP": 10, "38|P": 15, "40|M": 15 });
    // uma linha sem pc continua sem a chave (nenhuma chave nova aparece em quem nunca teve)
    expect("pc" in definirBase({ A: { base: 1, grades: {}, manuais: [] } }, "A", 3, prop, lista, GRADE).A).toBe(false);
  });

  it("linha com pc: a célula corrigida à mão vale, o resto segue a conta única do pç; igual ao calculado volta a calculado", () => {
    const d = definirCelula(comPcLinha, "A", "34|PPP", 9, prop, lista, GRADE, "letra");
    expect(d.A.manuais).toEqual(["34|PPP"]);
    expect(d.A.grades).toEqual({ "34|PPP": 9, "36|PP": 13, "38|P": 20, "40|M": 20 });
    expect(d.A.pc).toBe(60);
    const volta = definirCelula(d, "A", "34|PPP", 7, prop, lista, GRADE, "letra"); // 7 = o calculado (a conta única de 60)
    expect(volta.A.manuais).toEqual([]);
    expect(volta.A.grades).toEqual(comPcLinha.A.grades);
    // o calculado exibido na dica "calculado seria …" também vem da conta única
    expect(linhaVista(d.A, prop, lista, GRADE, "letra").celulas["34|PPP"]).toEqual({ valor: 9, calculado: 7, manual: true });
  });

  it("linha só com pc e base 0 (pç menor que Σ da proporção) continua existindo na normalização", () => {
    const d = normalizarDistribuicao({ A: { base: 0, pc: 3, grades: {}, manuais: [] } }, { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 }, lista, GRADE, "letra");
    expect(d.A).toEqual({ base: 0, pc: 3, grades: { "34|PPP": 1, "36|PP": 1, "38|P": 1 }, manuais: [] });
  });

  it("mudar a proporção refaz as células da linha com pc pela conta única nova (e mantém o pç)", () => {
    const nova = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
    const d = normalizarDistribuicao(comPcLinha, nova, lista, GRADE, "letra");
    expect(d.A.pc).toBe(60);
    expect(d.A.grades).toEqual({ "34|PPP": 15, "36|PP": 15, "38|P": 15, "40|M": 15 });
  });

  it("a normalização do slot (a que roda ao abrir a coleção) não suja uma distribuição que o banco refez", () => {
    const slot: PtSlot = {
      id: "s", modelo_id: "m", proporcoes: prop, tamanho_tipo: "letra",
      materiais: [{ artigo_id: null, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, ordem: 0, variantes: [
        cor({ grade_total: 60, grades: { "34|PPP": 7, "36|PP": 13, "38|P": 20, "40|M": 20 }, distribuicao: comPcLinha }),
      ] }],
    };
    expect(normalizarSlotDistribuicao(slot, { ligado: true, tamanhos: GRADE })).toBe(slot); // MESMO objeto = nada mudou
  });
});

// ─────────────────────────────────────────── MaterialBlock (render) ───────────────────────────────────────────
async function montarBloco(material: PtMaterial, extra: Record<string, unknown> = {}) {
  const { MaterialBlock } = await import("@/components/plan-tecido/MaterialBlock");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const mudancas: PtMaterial[] = [];
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(MaterialBlock, {
      material, onChange: (m: PtMaterial) => mudancas.push(m), onRemove: () => {},
      grade: { proporcoes: P1233, tamanho_tipo: "letra", tamanhos: GRADE }, ...extra,
    } as any)));
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return { container, mudancas, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}
// os campos de pç da cor = todos os inputs do bloco menos os do CABEÇALHO do material (consumo e, desde o LOSS do tecido, a perda %)
const camposPc = (c: HTMLElement) => [...c.querySelectorAll("input")].filter((i) => !/^pt-(consumo|loss)/.test(i.getAttribute("data-colab-path") ?? "")) as HTMLInputElement[];
function digita(input: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { setter.call(input, valor); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
const linhaDe = (input: HTMLInputElement) => input.closest("div[class*='border-dashed']") as HTMLElement;
const t1 = (vs: PtVariante[]): PtMaterial => ({ artigo_id: null, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, ordem: 0, variantes: vs });

describe("MaterialBlock — a tela usa a conta única", () => {
  it("digitar o pç refaz os tamanhos (1044 → 104)", async () => {
    const v = comPc(cor(), 1044, CTX, GRADE);
    const b = await montarBloco(t1([v]));
    digita(camposPc(b.container)[0], "104");
    const m = b.mudancas.at(-1)!;
    expect(m.variantes[0].grade_total).toBe(104);
    expect(m.variantes[0].grades).toEqual(destrincharGrade(104, P1233, GRADE, "letra"));
    b.unmount();
  });

  it("apagar o pç (0) deixa a cor na vaga, sem tamanhos", async () => {
    const b = await montarBloco(t1([comPc(cor(), 74, CTX, GRADE), cor({ variante_tecido_id: "vt-v", cor_id: "c-v", label: "Verde", cor_nome: "Verde", ordem: 2, grade_total: 5, grades: destrincharGrade(5, P1233, GRADE, "letra") })]));
    digita(camposPc(b.container)[0], "");
    const m = b.mudancas.at(-1)!;
    expect(m.variantes).toHaveLength(2);
    expect(m.variantes[0]).toMatchObject({ variante_tecido_id: "vt-azul", grade_total: 0, grades: {} });
    expect(m.variantes[1].grade_total).toBe(5);
    b.unmount();
  });

  it("cor não usada (0 pç) aparece apagadinha e continua editável; digitar pç a devolve", async () => {
    const zerada = cor({ grade_total: 0, grades: {} });
    const b = await montarBloco(t1([zerada]));
    const campo = camposPc(b.container)[0];
    expect(campo.disabled).toBe(false);
    expect(linhaDe(campo).className).toContain("opacity-55");
    expect(b.container.textContent).toContain("não usada");
    digita(campo, "30");
    const m = b.mudancas.at(-1)!;
    expect(m.variantes[0]).toMatchObject({ grade_total: 30, grades: destrincharGrade(30, P1233, GRADE, "letra") });
    b.unmount();
  });

  it("cor com peças não fica apagada nem marcada", async () => {
    const b = await montarBloco(t1([comPc(cor(), 20, CTX, GRADE)]));
    expect(linhaDe(camposPc(b.container)[0]).className).not.toContain("opacity-55");
    expect(b.container.textContent).not.toContain("não usada");
    b.unmount();
  });

  it("sinal âmbar 'fora da proporção' no pç só quando os tamanhos gravados fogem da conta única (total que SE ENCAIXA: 90 = 9 × 10)", async () => {
    const fora = await montarBloco(t1([cor({ grade_total: 90, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 27, "40|M": 33 } })]));
    const sinal = fora.container.querySelector("[aria-label='fora da proporção']");
    expect(sinal).not.toBeNull();
    expect(sinal!.className).toMatch(/amber/);
    expect(linhaDe(camposPc(fora.container)[0]).contains(sinal)).toBe(true); // junto do pç da própria cor
    fora.unmount();
    const ok = await montarBloco(t1([comPc(cor(), 90, CTX, GRADE)]));
    expect(ok.container.querySelector("[aria-label='fora da proporção']")).toBeNull();
    expect(ok.container.querySelector("[data-estado-grade]")).toBeNull(); // 90 = 10/20/30/30 exato: nenhuma mensagem
    ok.unmount();
  });

  it("§13.7: 91 = 10/20/30/31 (as linhas que o sistema já tinha repartido) NÃO é 'fora da proporção': o total não se encaixa (sobra 1) — âmbar com o texto, sem nome quando ninguém é conhecido", async () => {
    const b = await montarBloco(t1([cor({ grade_total: 91, grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 } })]));
    expect(b.container.querySelector("[aria-label='fora da proporção']")).toBeNull();
    const sinal = b.container.querySelector("button[data-estado-grade='nao_encaixa']");
    expect(sinal).not.toBeNull();
    expect(sinal!.className).toMatch(/amber/);
    expect(b.container.textContent).toContain("Esta cor está com total que não se encaixa na proporção, sobrando 1 peça.");
    b.unmount();
  });

  it("o forro (fora do Tecido 1) nunca acende o sinal de 'fora da proporção'", async () => {
    const forro: PtMaterial = { ...t1([cor({ grade_total: 91, grades: { "34|PPP": 91 } })]), tipo: "forro" };
    const b = await montarBloco(forro);
    expect(b.container.querySelector("[aria-label='fora da proporção']")).toBeNull();
    b.unmount();
  });

  it("promover fantasma (cor do grupo): nasce limpa — só a identidade e o pç digitado", async () => {
    const vizinha = cor({
      id: "pv-vizinho", variante_tecido_id: "vt-verde", cor_id: "c-verde", label: "Verde", cor_nome: "Verde", ordem: 9, multiplicador: 4,
      grades: { "34|PPP": 77 }, grade_total: 77, atende: ["plan:c-azul|"], distribuicao: { L1: { base: 1, grades: { "34|PPP": 1 }, manuais: [] } },
    });
    const b = await montarBloco(t1([comPc(cor(), 10, CTX, GRADE)]), { variantesGrupo: [vizinha] });
    const campos = camposPc(b.container); // ordem alfabética: Azul (real), Verde (do grupo)
    expect(campos).toHaveLength(2);
    digita(campos[1], "30");
    const m = b.mudancas.at(-1)!;
    expect(m.variantes).toHaveLength(2);
    const nova = m.variantes.find((x) => x.variante_tecido_id === "vt-verde")!;
    expect(nova).toMatchObject({ grade_total: 30, cor_id: "c-verde", label: "Verde", grades: destrincharGrade(30, P1233, GRADE, "letra") });
    for (const k of ["id", "distribuicao", "atende"]) expect(k in nova, `não leva ${k}`).toBe(false);
    expect(m.variantes.map((x) => x.ordem)).toEqual([1, 2]);
    b.unmount();
  });
});

// ─────────────────────────────────────── Rodada de ajuste 1 (revisão = Needs fixes) ───────────────────────────────────────
describe("I1 — comPc só refaz os tamanhos quando chega um pç DIFERENTE (desenho 5.1.3)", () => {
  const aMao = { "34|PPP": 10, "36|PP": 10, "38|P": 27, "40|M": 27 }; // 74, fora da proporção (feita à mão no Planejamento)

  it("pç igual ao da cor e tamanhos que somam esse pç = a grade feita à mão continua (devolve a MESMA cor)", () => {
    const v = cor({ grade_total: 74, grades: aMao });
    const r = comPc(v, 74, CTX, GRADE);
    expect(r).toBe(v);
    expect(r.grades).toEqual(aMao);
  });

  it("pç igual + cor marcada oculta: a marca sai, os tamanhos ficam", () => {
    const r = comPc(cor({ grade_total: 74, grades: aMao, oculta: true }), 74, CTX, GRADE);
    expect(r.oculta).toBe(false);
    expect(r.grades).toEqual(aMao);
  });

  it("pç igual mas tamanhos que NÃO somam o pç = refaz (o reparo do 104 × 1044)", () => {
    const quebrada = cor({ grade_total: 104, grades: destrincharGrade(1044, P1233, GRADE, "letra") });
    const r = comPc(quebrada, 104, CTX, GRADE);
    expect(r.grades).toEqual(destrincharGrade(104, P1233, GRADE, "letra"));
    expect(emOrdem(r.grades)).toEqual([11, 22, 33, 33, 0, 0]); // §13.1: 99 + sobra 5 (a conta nova não reparte a sobra)
    expect(estadoDaCorPt(r, CTX, GRADE)).toEqual({ tipo: "sobra", sobra: 5 }); // e não "os tamanhos somam 1044": o estado de agora é o da SOBRA
  });

  it("pç igual + tamanhos JÁ na forma da sobra (74 = 8/16/24/24) = nada muda (a MESMA cor volta: sair do campo não suja a linha)", () => {
    const v = cor({ grade_total: 74, grades: destrincharGrade(74, P1233, GRADE, "letra") });
    expect(comPc(v, 74, CTX, GRADE)).toBe(v);
  });

  it("pç igual mas sem tamanhos gravados = refaz pela conta única", () => {
    const r = comPc(cor({ grade_total: 74, grades: {} }), 74, CTX, GRADE);
    expect(r.grades).toEqual(destrincharGrade(74, P1233, GRADE, "letra"));
  });

  it("pç DIFERENTE continua refazendo a grade feita à mão (5.1.5)", () => {
    const r = comPc(cor({ grade_total: 74, grades: aMao }), 75, CTX, GRADE);
    expect(r.grades).toEqual(destrincharGrade(75, P1233, GRADE, "letra"));
  });

  it("a proporção que mudou refaz MESMO com o pç igual (comProporcao não passa pela regra do pç igual)", () => {
    const slot: PtSlot = { id: "s", modelo_id: "m", proporcoes: P1233, tamanho_tipo: "letra", materiais: [{ artigo_id: null, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, ordem: 0, variantes: [cor({ grade_total: 74, grades: aMao })] }] };
    const nova = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
    expect(comProporcao(slot, nova, GRADE).materiais[0].variantes[0].grades).toEqual(destrincharGrade(74, nova, GRADE, "letra"));
  });
});

describe("I2 — o dialog 'Distribuir por loja' é a 2ª via de mudar a proporção: refaz as cores NÃO distribuídas do Tecido 1", () => {
  const NOVA = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
  const dist: Distribuicao = { L1: { base: 10, grades: { "34|PPP": 10, "36|PP": 10, "38|P": 10, "40|M": 10 }, manuais: [] } };
  const montar = (): PtSlot => ({
    id: "s1", modelo_id: "m1", proporcoes: P1233, tamanho_tipo: "letra",
    materiais: [{ artigo_id: null, tipo: "tecido", numero: 1, consumo: 1, loss_percent: 0, ordem: 0, variantes: [
      cor({ grade_total: 74, grades: destrincharGrade(74, P1233, GRADE, "letra") }), // normal, com peças
      cor({ variante_tecido_id: "vt-d", cor_id: "c-d", label: "Rosa", cor_nome: "Rosa", ordem: 2, grade_total: 40, grades: dist.L1.grades, distribuicao: dist }), // distribuída
      cor({ variante_tecido_id: "vt-v", cor_id: "c-v", label: "Verde", cor_nome: "Verde", ordem: 3, grade_total: 0, grades: {} }), // não usada
    ] }],
  });
  const resultado = (o: Partial<{ distPorCor: Record<string, Distribuicao>; propMudou: boolean; proporcoes: Record<string, number> }> = {}) => ({
    distPorCor: { "vt-d": dist }, proporcoes: NOVA, propMudou: true, ...o,
  });

  it("mudar a proporção pelo dialog refaz uma cor não distribuída (e deixa a distribuída e a não usada como o dialog devolveu)", async () => {
    const { aplicarDistribuicaoNoSlot } = await import("@/components/plan-tecido/ModelCard");
    const antes = montar();
    const r = aplicarDistribuicaoNoSlot(antes, resultado(), GRADE);
    expect(r.proporcoes).toEqual({ ...P1233, ...NOVA });
    const [normal, rosa, verde] = r.materiais[0].variantes;
    expect(normal.grade_total).toBe(74);
    expect(normal.grades).toEqual(destrincharGrade(74, { ...P1233, ...NOVA }, GRADE, "letra"));
    expect(rosa).toMatchObject({ grade_total: 40, distribuicao: dist });
    expect(verde).toMatchObject({ grade_total: 0, grades: {} });
  });

  it("proporção que não mudou (propMudou false) ou com os mesmos pesos NÃO refaz a grade feita à mão", async () => {
    const { aplicarDistribuicaoNoSlot } = await import("@/components/plan-tecido/ModelCard");
    const aMao = montar();
    aMao.materiais[0].variantes[0] = cor({ grade_total: 74, grades: { "34|PPP": 10, "36|PP": 10, "38|P": 27, "40|M": 27 } });
    expect(aplicarDistribuicaoNoSlot(aMao, resultado({ propMudou: false }), GRADE).materiais[0].variantes[0].grades).toEqual({ "34|PPP": 10, "36|PP": 10, "38|P": 27, "40|M": 27 });
    expect(aplicarDistribuicaoNoSlot(aMao, resultado({ proporcoes: { ...P1233 } }), GRADE).materiais[0].variantes[0].grades).toEqual({ "34|PPP": 10, "36|PP": 10, "38|P": 27, "40|M": 27 });
  });

  it("cor distribuída que PERDEU todas as linhas no dialog vira 0 pç (R10) e não derruba a conta", async () => {
    const { aplicarDistribuicaoNoSlot } = await import("@/components/plan-tecido/ModelCard");
    const r = aplicarDistribuicaoNoSlot(montar(), resultado({ distPorCor: { "vt-d": {} } }), GRADE);
    expect(r.materiais[0].variantes[1]).toMatchObject({ grade_total: 0, grades: {}, distribuicao: {} });
    expect(r.materiais[0].variantes[0].grades).toEqual(destrincharGrade(74, { ...P1233, ...NOVA }, GRADE, "letra"));
  });
});

describe("I3 — o selo 'não usada' nunca gera o triângulo vermelho '+N'", () => {
  const triangulo = (c: HTMLElement) => c.querySelector("[aria-label='Mais avisos desta cor']");
  const planejada = (): PtVariante => cor({ variante_tecido_id: null, cor_id: "c-x", cor_apelido_id: "ap-x", label: "Preto - Fosco", cor_nome: "Preto", grade_total: 0, grades: {} });

  it("cor nova (planejada, 0 pç): fica o selo 'planejada', sem 'não usada' e sem triângulo vermelho", async () => {
    const b = await montarBloco(t1([planejada()]));
    expect(b.container.textContent).toContain("planejada");
    expect(b.container.textContent).not.toContain("não usada");
    expect(triangulo(b.container)).toBeNull();
    expect(linhaDe(camposPc(b.container)[0]).className).toContain("opacity-55"); // continua apagadinha
    b.unmount();
  });

  it("0 pç em bloco com mais de um tecido (selo do fornecedor): o fornecedor é o selo e não há triângulo", async () => {
    const m = { ...t1([cor({ grade_total: 0, grades: {} })]), artigo_id: "art-A", artigo_ids_extra: ["art-B"] };
    const b = await montarBloco(m);
    expect(b.container.textContent).not.toContain("não usada");
    expect(triangulo(b.container)).toBeNull();
    b.unmount();
  });

  it("sem nenhum outro selo, 'não usada' é o selo principal (sem triângulo); 'Digite as peças' só no Tecido 1", async () => {
    const tec = await montarBloco(t1([cor({ grade_total: 0, grades: {} })]));
    const selo = tec.container.querySelector("span[title^='Cor sem peças']") as HTMLElement;
    expect(selo.textContent).toBe("não usada");
    expect(selo.title).toContain("Digite as peças");
    expect(triangulo(tec.container)).toBeNull();
    tec.unmount();
    const forro = await montarBloco({ ...t1([cor({ grade_total: 0, grades: {} })]), tipo: "forro" });
    const seloF = forro.container.querySelector("span[title^='Cor sem peças']") as HTMLElement;
    expect(seloF.textContent).toBe("não usada");
    expect(seloF.title).not.toContain("Digite");
    expect(triangulo(forro.container)).toBeNull();
    forro.unmount();
  });

  it("o aviso vermelho de verdade (tamanhos que não somam o pç) segue acendendo o triângulo", async () => {
    const b = await montarBloco(t1([cor({ grade_total: 50, grades: { "34|PPP": 10 } })]));
    expect(triangulo(b.container)).not.toBeNull();
    b.unmount();
  });
});
