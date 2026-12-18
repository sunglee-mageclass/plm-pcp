// LOSS do tecido no Plan. Tecido — T1: fonte ÚNICA da conta de metros no TS (`metrosVariante`, espelho de `public._plan_tecido_metros_variante`).
// Casos compartilhados com o SQL: tests/fixtures/loss-tecido-casos.ts (SQL em tests/integration/loss-tecido.test.ts).
import { describe, it, expect } from "vitest";
import { CASOS_METROS, CASOS_CUSTO, TOLERANCIA_CUSTO } from "../fixtures/loss-tecido-casos";
import {
  metrosVariante, necessidadeVariante, clampLoss, metrosDaVariante, slotMetros, necessidadePorTecido, necessidadePorVarianteDaArvore, necVivoPorVariante,
  custoMateriaisPrevisto, linhaResumoAoVivo, estoqueDoArtigo, detalheOc, type CoberturaVarRow,
} from "@/lib/plan-tecido/calc";
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "@/lib/plan-tecido/types";
import { makeEmptyBlocks, recomputeBlock } from "@/components/desenvolvimento/modelo-detail/types";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

describe("loss-tecido T1 — metrosVariante / necessidadeVariante / clampLoss", () => {
  it.each(CASOS_METROS)("metrosVariante $nome", (c) =>
    expect(metrosVariante(c.consumo, c.loss, c.grade, c.mult)).toBeCloseTo(c.esperado, 9),
  );

  it("necessidadeVariante sem o 4º parâmetro = sem perda (chamadores antigos)", () =>
    expect(necessidadeVariante(1.4, 90, 1)).toBeCloseTo(126, 9));

  it("necessidadeVariante(…, loss) delega", () => expect(necessidadeVariante(1.72, 104, 1, 5)).toBeCloseTo(187.824, 9));

  it("necessidadeVariante com loss 0 explícito = a conta de antes (consumo × grade × mult), bit a bit", () => {
    for (const [consumo, grade, mult] of [
      [1.4, 90, 1],
      [0.8, 90, 1],
      [1, 10, 0.5],
      [1.35, 12, 1.1],
      [1.72, 104, 1],
    ])
      expect(necessidadeVariante(consumo, grade, mult, 0)).toBe(consumo * grade * mult);
  });

  it("entradas inválidas viram 0 (consumo/loss/grade) e o multiplicador ausente vale 1, como o SQL (coalesce)", () => {
    expect(metrosVariante(NaN, 5, 10, 1)).toBe(0);
    expect(metrosVariante(1.5, NaN, 10, 1)).toBeCloseTo(15, 9);
    expect(metrosVariante(1.5, 5, NaN, 1)).toBe(0);
    expect(metrosVariante(1.5, 0, 10, undefined as unknown as number)).toBeCloseTo(15, 9);
    expect(metrosVariante(1.5, 0, 10, null as unknown as number)).toBeCloseTo(15, 9);
    expect(metrosVariante(1.5, 0, 10, 0)).toBe(0); // multiplicador 0 continua 0 (só null/undefined cai em 1)
  });

  it.each([
    [-3, 0],
    [150, 100],
    [NaN, 0],
    ["", 0],
    [5, 5],
    ["7", 7],
    [null, 0],
    [undefined, 0],
    [100, 100],
    [0, 0],
    // 2 casas como o `numeric(5,2)` do banco (meio para cima, pela representação decimal — `Math.round(x * 100)` erraria 5,555 e 1,005 por ponto flutuante)
    [5.555, 5.56],
    [5.554, 5.55],
    [1.005, 1.01],
    [12.345, 12.35],
    [0.004, 0],
    [0.005, 0.01],
    [99.999, 100],
    [100.004, 100],
    [7.5, 7.5],
    [1e-7, 0],
    ["5.555", 5.56],
  ])("clampLoss(%p) = %p", (i, o) => expect(clampLoss(i)).toBe(o));
});

describe("loss-tecido T1 — o custo do card (recomputeBlock) bate com a fixture de custo (tolerância R-CD4)", () => {
  it.each(CASOS_CUSTO)("recomputeBlock $nome", (c) => {
    const bloco = { ...makeEmptyBlocks()[0], artigo_id: "a1", consumo: c.consumo, loss_percent: c.loss };
    const r = recomputeBlock(bloco, { a1: { preco_por_metro: c.preco } });
    expect(Math.abs(r.custo_previsto - c.esperado)).toBeLessThanOrEqual(TOLERANCIA_CUSTO + 1e-9);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// T4 — a TELA conta metros com perda e cor cortada pela ENVIADA (`metrosDaVariante`), o custo da vaga = o do card e o
// Resumo ao vivo desconta o que o card cortado já baixou. Espelho TS do que a 370000 faz no servidor (T2/T3).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const vr = (id: string, grade_total: number, extra: Partial<PtVariante> = {}): PtVariante =>
  ({ variante_tecido_id: id, label: id, ordem: 1, multiplicador: 1, grades: {}, grade_total, ...extra });
const mt = (variantes: PtVariante[], extra: Partial<PtMaterial> = {}): PtMaterial =>
  ({ artigo_id: "A", artigo_nome: "Jersey", unidade_medida: "metro", rendimento: null, tipo: "tecido", numero: 1, consumo: 2.5, loss_percent: 5, ordem: 0, variantes, ...extra });
const sl = (materiais: PtMaterial[], extra: Partial<PtSlot> = {}): PtSlot => ({ modelo_id: null, materiais, ...extra });
const arvDe = (...slots: PtSlot[]): PtArvore => ({ colecao_id: "c", subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots }] }] });

describe("loss-tecido T4 — metrosDaVariante: a enviada vence (inclusive 0); sem ela, consumo × (1 + perda) × grade × mult", () => {
  const m = { consumo: 2.5, loss_percent: 5 };
  it("metragem_enviada > 0 vence a conta do plano", () => {
    expect(metrosDaVariante(m, { grade_total: 80, multiplicador: 1, metragem_enviada: 127.8 })).toBe(127.8);
  });
  it("[RF-2] enviada 0 (cor sem linha na Explosão de card cortado) vale 0 — NÃO cai na conta do plano", () => {
    expect(metrosDaVariante(m, { grade_total: 80, multiplicador: 1, metragem_enviada: 0 })).toBe(0);
  });
  it("null / ausente → consumo × (1 + perda/100) × grade × mult", () => {
    expect(metrosDaVariante(m, { grade_total: 80, multiplicador: 1, metragem_enviada: null })).toBeCloseTo(210, 9);
    expect(metrosDaVariante(m, { grade_total: 80, multiplicador: 1 })).toBeCloseTo(210, 9);
    expect(metrosDaVariante({ consumo: 1.72, loss_percent: 5 }, { grade_total: 104, multiplicador: 1 })).toBeCloseTo(187.824, 9); // BTCC0541
  });
  it("enviada inválida (NaN) vale 0, como o `Number(x) || 0` do desenho", () => {
    expect(metrosDaVariante(m, { grade_total: 80, multiplicador: 1, metragem_enviada: NaN })).toBe(0);
  });
});

describe("loss-tecido T4 — slotMetros / necessidadePorTecido / necessidadePorVarianteDaArvore / necVivoPorVariante com perda e com cor cortada", () => {
  // OPVC1596 (cópia): card cortado com 3 cores enviadas 127,8 + 247 + 167 = 541,8 m (o plano, com perda, daria outro número)
  const cortado = (): PtSlot => sl([mt([vr("v1", 80, { metragem_enviada: 127.8 }), vr("v2", 100, { metragem_enviada: 247 }), vr("v3", 60, { metragem_enviada: 167 })])], { id: "s-cortado", modelo_id: "m-cortado" });
  const comPerda = (): PtSlot => sl([mt([vr("v1", 80, { metragem_enviada: null })])], { id: "s-aberto", modelo_id: "m-aberto" }); // 2,5 × 1,05 × 80 = 210
  it("slotMetros: card cortado = Σ enviada (541,8); card aberto = com perda (210)", () => {
    expect(slotMetros(cortado())).toBeCloseTo(541.8, 9);
    expect(slotMetros(comPerda())).toBeCloseTo(210, 9);
    expect(slotMetros(comPerda(), "forro")).toBe(0);
  });
  it("slotMetros: a perda da vaga SEM card também conta (loss_percent do material)", () => {
    expect(slotMetros(sl([mt([vr("v1", 100)], { loss_percent: 18, consumo: 1.5 })]))).toBeCloseTo(177, 9); // 1,5 × 1,18 × 100
  });
  it("necessidadePorTecido: total do artigo e por variante = enviada no cortado + perda no aberto", () => {
    const [t] = necessidadePorTecido(arvDe(cortado(), comPerda()));
    expect(t.totalMetros).toBeCloseTo(541.8 + 210, 9);
    expect(t.variantes.find((x) => x.variante_tecido_id === "v1")!.metros).toBeCloseTo(127.8 + 210, 9);
    expect(t.variantes.find((x) => x.variante_tecido_id === "v2")!.metros).toBeCloseTo(247, 9);
    expect(t.variantes.find((x) => x.variante_tecido_id === "v3")!.metros).toBeCloseTo(167, 9);
  });
  it("necVivoPorVariante / necessidadePorVarianteDaArvore: mesmo número; enviada 0 → a variante SOME do mapa (não entra com 0)", () => {
    const zerada = sl([mt([vr("v1", 80, { metragem_enviada: 127.8 }), vr("v9", 50, { metragem_enviada: 0 })])], { modelo_id: "m-cortado2" });
    const arv = arvDe(cortado(), comPerda(), zerada);
    const vivo = necVivoPorVariante(arv);
    expect(vivo.get("v1")).toBeCloseTo(127.8 + 210 + 127.8, 9);
    expect(vivo.get("v2")).toBeCloseTo(247, 9);
    expect(vivo.has("v9")).toBe(false);
    const daArvore = necessidadePorVarianteDaArvore(arv);
    for (const [k, v] of vivo) expect(daArvore.get(k), k).toBeCloseTo(v, 9);
    expect([...daArvore.keys()].sort()).toEqual([...vivo.keys()].sort());
  });
  it("[M1 da T5] cor OCULTA de card CORTADO com enviada continua contando no Modo Plano, igual ao Resumo (como o servidor); oculta de card aberto segue de fora", () => {
    // como `comOcultaDoPlano` (engine.ts): oculta, grades vazias e grade_total 0 — a `metragem_enviada` do cortado fica
    const cortadoOculta = sl([mt([vr("v1", 0, { oculta: true, metragem_enviada: 127.8 }), vr("v2", 100, { metragem_enviada: 247 })])], { id: "s-co", modelo_id: "m-co" });
    const abertoOculta = sl([mt([vr("v1", 0, { oculta: true }), vr("v3", 80)])], { id: "s-ao", modelo_id: "m-ao" });
    const arv = arvDe(cortadoOculta, abertoOculta);
    const vivo = necVivoPorVariante(arv);
    const daArvore = necessidadePorVarianteDaArvore(arv);
    expect(daArvore.get("v1")).toBeCloseTo(127.8, 9); // só o cortado entra; o oculto do card aberto (0 peças) não
    expect(daArvore.get("v2")).toBeCloseTo(247, 9);
    expect(daArvore.get("v3")).toBeCloseTo(210, 9); // 2,5 × 1,05 × 80
    for (const [k, v] of vivo) expect(daArvore.get(k), k).toBeCloseTo(v, 9); // Modo Plano = Resumo
    expect([...daArvore.keys()].sort()).toEqual([...vivo.keys()].sort());
    // sem a enviada (card aberto), a cor oculta continua fora
    expect(necessidadePorVarianteDaArvore(arvDe(abertoOculta)).has("v1")).toBe(false);
  });
  it("sem a chave `metragem_enviada` e sem perda = a conta de sempre (consumo × grade × mult)", () => {
    const [t] = necessidadePorTecido(arvDe(sl([mt([vr("v1", 90)], { consumo: 1.4, loss_percent: 0 })])));
    expect(t.totalMetros).toBeCloseTo(126, 9);
  });
  it("detalheOc (a Demanda por OC) usa a mesma conta: o card cortado reserva a ENVIADA, o aberto reserva com perda", () => {
    const d = detalheOc(arvDe(cortado(), comPerda()), { "m-cortado": ["oc1"], "m-aberto": ["oc1"] }, {}, new Set(["m-cortado"]));
    expect(d.reservPorOc.get("oc1")).toBeCloseTo(541.8 + 210, 6);
    expect(d.comprometidoPorOc.get("oc1")).toBeCloseTo(541.8, 6);
  });
});

describe("loss-tecido T4 — custoMateriaisPrevisto = o custo do card (recomputeBlock), com perda e também na vaga SEM card", () => {
  const slotDe = (c: { preco: number; consumo: number; loss: number }, extra: Partial<PtSlot> = {}): PtSlot =>
    sl([mt([], { preco_por_metro: c.preco, consumo: c.consumo, loss_percent: c.loss })], extra);
  it.each(CASOS_CUSTO)("$nome: igual ao recomputeBlock e a no máximo a tolerância R-CD4 do SQL", (c) => {
    const bloco = { ...makeEmptyBlocks()[0], artigo_id: "a1", consumo: c.consumo, loss_percent: c.loss };
    const doCard = recomputeBlock(bloco, { a1: { preco_por_metro: c.preco } }).custo_previsto;
    expect(custoMateriaisPrevisto(slotDe(c))).toBe(doCard); // mesma expressão, mesma ordem, mesmo arredondamento
    expect(Math.abs(custoMateriaisPrevisto(slotDe(c)) - c.esperado)).toBeLessThanOrEqual(TOLERANCIA_CUSTO + 1e-9);
  });
  it("vale para a vaga SEM card (modelo_id null) e COM card — o poder de venda usa o mesmo custo do card", () => {
    const c = { preco: 20.04, consumo: 1.72, loss: 5 }; // BTCC0541: 36,19
    expect(custoMateriaisPrevisto(slotDe(c, { modelo_id: null }))).toBeCloseTo(36.19, 9);
    expect(custoMateriaisPrevisto(slotDe(c, { modelo_id: "m1" }))).toBeCloseTo(36.19, 9);
  });
  it("arredonda POR MATERIAL (2 casas) e depois soma; material sem preço fica de fora", () => {
    const slot = sl([
      mt([], { preco_por_metro: 20.04, consumo: 1.72, loss_percent: 5 }),                      // 36,19
      mt([], { preco_por_metro: 12, consumo: 1.5, loss_percent: 18, tipo: "forro", numero: 1 }), // 21,24
      mt([], { preco_por_metro: null, consumo: 9, loss_percent: 5, tipo: "forro", numero: 2 }),
    ]);
    expect(custoMateriaisPrevisto(slot)).toBeCloseTo(36.19 + 21.24, 9);
  });
  it("arredonda POR MATERIAL e NÃO só o total (T4-M1): 2 materiais de 0,125 → 0,13 + 0,13 = 0,26 — o arredondamento só do total daria round(0,25) = 0,25", () => {
    // O caso acima não distingue: 36,19224 + 21,24 = 57,43224 → 57,43 dos dois jeitos. Aqui o arredondamento por material (0,125 → 0,13, meio para cima) soma 0,26 e o do total, 0,25:
    // a mutação "round só no total" em `custoMateriaisPrevisto` tem de derrubar este teste (e o card — `recomputeBlock` — arredonda por bloco, então é o por material que vale).
    const doisMeios = sl([
      mt([], { preco_por_metro: 0.125, consumo: 1, loss_percent: 0 }),
      mt([], { preco_por_metro: 0.125, consumo: 1, loss_percent: 0, tipo: "forro", numero: 1 }),
    ]);
    expect(custoMateriaisPrevisto(doisMeios)).toBeCloseTo(0.26, 9);
    expect(Math.abs(custoMateriaisPrevisto(doisMeios) - 0.25)).toBeGreaterThan(0.005);
    // cada material sozinho = o custo do card (`recomputeBlock`, 2 casas): a soma dos cards bate com a soma por material
    const bloco = (n: number) => ({ ...makeEmptyBlocks()[0], artigo_id: "a1", consumo: n, loss_percent: 0 });
    const card = recomputeBlock(bloco(1), { a1: { preco_por_metro: 0.125 } }).custo_previsto;
    expect(card).toBeCloseTo(0.13, 9);
    expect(custoMateriaisPrevisto(doisMeios)).toBeCloseTo(card + card, 9);
  });
});

describe("loss-tecido T4 — linhaResumoAoVivo desconta o que o card cortado já baixou", () => {
  const base = { fisico_m: 100, prev_receb_m: 0, reserva_outras_m: 0 };
  it("plan 432 (bruto) com cortado 288 → planAberto 144; est 100 → compr 44, sob 0; plan exibido segue o bruto", () => {
    const r = linhaResumoAoVivo({ ...base, planRascunho: 432, cortado_baixado_m: 288 });
    expect(r).toMatchObject({ plan: 432, est: 100, sob: 0, compr: 44, cortado: 288 });
  });
  it("cortado maior que o plano: o aberto é 0 (nunca negativo) e o estoque inteiro sobra", () => {
    const r = linhaResumoAoVivo({ ...base, planRascunho: 200, cortado_baixado_m: 300 });
    expect(r).toMatchObject({ plan: 200, sob: 100, compr: 0, cortado: 300 });
  });
  it("sem a chave (ou 0 / inválida) = a conta de hoje", () => {
    const hoje = { plan: 432, est: 100, sob: 0, compr: 332 };
    expect(linhaResumoAoVivo({ ...base, planRascunho: 432 })).toMatchObject({ ...hoje, cortado: 0 });
    expect(linhaResumoAoVivo({ ...base, planRascunho: 432, cortado_baixado_m: 0 })).toMatchObject({ ...hoje, cortado: 0 });
    expect(linhaResumoAoVivo({ ...base, planRascunho: 432, cortado_baixado_m: NaN })).toMatchObject({ ...hoje, cortado: 0 });
    expect(linhaResumoAoVivo({ ...base, planRascunho: 50 })).toMatchObject({ plan: 50, sob: 50, compr: 0 });
  });
});

describe("loss-tecido T4 — estoqueDoArtigo soma cortadoBaixado por artigo", () => {
  const cob: CoberturaVarRow[] = [
    { artigo_id: "A", variante_tecido_id: "v1", nec_m: 100, deficit_m: 0, fisico_m: 10, cortado_baixado_m: 288, cortado_credito_m: 206.22 },
    { artigo_id: "A", variante_tecido_id: "v2", nec_m: 50, deficit_m: 5, fisico_m: 20, cortado_baixado_m: 12 },
    { artigo_id: "A", variante_tecido_id: "v3", nec_m: 50, deficit_m: 5, fisico_m: 5 }, // sem a chave = 0
    { artigo_id: "B", variante_tecido_id: "v4", nec_m: 9, deficit_m: 9, cortado_baixado_m: 77 },
  ];
  it("soma por artigo; a linha sem a chave conta 0; artigo sem cobertura = 0", () => {
    expect(estoqueDoArtigo(cob, "A").cortadoBaixado).toBeCloseTo(300, 9);
    expect(estoqueDoArtigo(cob, "B").cortadoBaixado).toBe(77);
    expect(estoqueDoArtigo(cob, "Z").cortadoBaixado).toBe(0);
    expect(estoqueDoArtigo(null, "A").cortadoBaixado).toBe(0);
  });
  it("não mexe nas outras parcelas", () => {
    const e = estoqueDoArtigo(cob, "A");
    expect(e.fisico).toBe(35);
    expect(e.estLivre).toBe(35);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// T6 — o MANUAL conta o que a tela e o banco fazem com a perda (desenho §7). Texto para a equipe: frases curtas, sem jargão de código.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("loss-tecido T6 — Manual: a perda entra na necessidade e na compra de tecido", () => {
  const PT = "criacao_plan_tecido";
  const PL = "criacao_planejamento";
  const ajudaManual = (pageKey: string, secaoId: string, campo: string): string => {
    const v = conteudoDaTela(pageKey).find((x) => x.id === secaoId)?.campos?.find((c) => c.campo === campo);
    expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
    return JSON.stringify(v!.ajuda);
  };
  const JARGAO = /ramo \(|md5|RPC|migration|\bSQL\b|nec_m|deficit_m/i;

  it("Necessidade (PLAN) cita consumo × (1 + perda) e o que foi enviado ao corte (cortado conta pelo enviado; sem nenhuma cor enviada, pela grade)", () => {
    const a = ajudaManual(PT, "coberturas", "necessidade");
    expect(a).toMatch(/1 \+ perda/);
    expect(a).toMatch(/enviado ao corte/);
    expect(a).toMatch(/nenhuma cor/); // §9: cortado sem metragem enviada em nenhuma cor continua pela grade
    expect(a).toMatch(/entretela/); // Ruling 11: material do corte fora do plano também conta
    expect(a).not.toMatch(JARGAO);
  });

  it("A comprar (COMPR) cita o desconto do que o produto cortado já tirou do estoque (nada pedido 2×)", () => {
    const a = ajudaManual(PT, "coberturas", "comprar");
    expect(a).toMatch(/já tirou do estoque/);
    expect(a).toMatch(/nada é pedido duas vezes/);
    expect(a).not.toMatch(JARGAO);
  });

  it("OCs vinculadas: a demanda por OC também usa a perda e o enviado ao corte", () => {
    const a = ajudaManual(PT, "coberturas", "ocs");
    expect(a).toMatch(/perda/);
    expect(a).toMatch(/enviado ao corte/);
  });

  it("campo perda da vaga: a mesma do card (nos dois sentidos); trava junto com o consumo; 0 a 100; custo/poder de venda alinhado ao card", () => {
    const a = ajudaManual(PT, "modo-plano", "perda");
    expect(a).toMatch(/mesma do card/);
    expect(a).toMatch(/% Loss/);
    expect(a).toMatch(/trava junto com o consumo/);
    expect(a).toMatch(/“% Loss CAD” muda junto/);
    expect(a).not.toMatch(/edite no Planejamento/);
    expect(a).toMatch(/0 a 100/);
    expect(a).toMatch(/poder de venda/);
    expect(a).not.toMatch(JARGAO);
  });

  it("chip CORTADO: a cor conta pela metragem enviada ao corte", () => {
    const a = ajudaManual(PT, "modo-plano", "cortado");
    expect(a).toMatch(/CORTADO/);
    expect(a).toMatch(/enviada ao corte/);
    expect(a).not.toMatch(JARGAO);
  });

  it("Modo Plano: PLAN já traz a perda; SOB/COMPR só contam o que falta cortar (hover 'já cortado')", () => {
    const a = ajudaManual(PT, "modo-plano", "est_plan_sob_compr");
    expect(a).toMatch(/perda/);
    expect(a).toMatch(/já cortado/);
  });

  it("peças por cor (pç/pedido): os 74 × consumo × (1 + perda)", () => {
    expect(ajudaManual(PT, "como-usar", "grade-cor")).toMatch(/74 × consumo × \(1 \+ perda\)/);
  });

  it("Planejamento › ficha de materiais › tecidos: a perda entra no custo E na necessidade/compra de tecido", () => {
    const a = ajudaManual(PL, "bom", "tecidos");
    expect(a).toMatch(/perda/);
    expect(a).toMatch(/custo/);
    expect(a).toMatch(/compra de tecido/);
  });
});
