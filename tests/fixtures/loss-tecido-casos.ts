// Casos COMPARTILHADOS do anti-drift da CONTA DE METROS DE TECIDO com PERDA (LOSS no Plan. Tecido — Deploy A, migration
// 20261231370000_loss_tecido_compra; desenho docs/superpowers/specs/2026-12-17-loss-tecido-design.md §3.1):
//   tests/unit/plan-tecido-loss.test.ts            → metrosVariante/necessidadeVariante (TS, src/lib/plan-tecido/calc.ts) e o custo do card
//                                                    (recomputeBlock) contra CASOS_METROS / CASOS_CUSTO
//   tests/integration/loss-tecido.test.ts          → public._plan_tecido_metros_variante (SQL, o que o servidor usa na necessidade/compra) e
//                                                    public._custo_linha (SQL, o custo que o card grava) contra os MESMOS casos
// A conta é UMA só: consumo × (1 + perda/100) × grade × multiplicador, SEM arredondar (a prévia do pedido arredonda o déficit a 4 casas;
// a reserva do estoque, `_estoque_tecido_core.reserva_mod`, já usa a mesma expressão inline). `esperado` = o valor EXATO do SQL (numeric);
// os metros são exatos a 1e-9 nos dois lados (nenhum round). O custo é o que tem tolerância (arredonda a 2 casas; o TS em ponto flutuante
// pode divergir até TOLERANCIA_CUSTO por linha — R-CD4: vale o servidor). Toda entrada é serializável em JSON.
// Mudou a regra? Mude TS, SQL e AQUI.

export type CasoMetros = {
  nome: string;
  /** consumo por peça (m/pç). */
  consumo: number;
  /** perda (%), a mesma `loss_percent` do card / da vaga. */
  loss: number;
  /** grade_total da variante (peças). */
  grade: number;
  /** multiplicador da variante (1 = normal). */
  mult: number;
  /** metros = consumo × (1 + loss/100) × grade × mult. */
  esperado: number;
};

export const CASOS_METROS: CasoMetros[] = [
  { nome: "loss 0 (sem perda: 1,4 × 90 = 126)", consumo: 1.4, loss: 0, grade: 90, mult: 1, esperado: 126 },
  { nome: "loss 5 (2 × 1,05 × 100)", consumo: 2, loss: 5, grade: 100, mult: 1, esperado: 210 },
  { nome: "loss 18 (1,5 × 1,18 × 40)", consumo: 1.5, loss: 18, grade: 40, mult: 1, esperado: 70.8 },
  { nome: "consumo 0 → 0 metros", consumo: 0, loss: 5, grade: 104, mult: 1, esperado: 0 },
  { nome: "mult 2 (1,2 × 1,05 × 10 × 2)", consumo: 1.2, loss: 5, grade: 10, mult: 2, esperado: 25.2 },
  { nome: "mult 0,5 (1 × 1,1 × 10 × 0,5)", consumo: 1, loss: 10, grade: 10, mult: 0.5, esperado: 5.5 },
  { nome: "grade 0 → 0 metros", consumo: 1.72, loss: 5, grade: 0, mult: 1, esperado: 0 },
  { nome: "loss 100 (dobra)", consumo: 1, loss: 100, grade: 3, mult: 1, esperado: 6 },
  // caso real da cópia (Ave Rara): CALÇA ANDREZA, JERSEY BASQUIAT VERMELHO-CEREJA — Plan. Tecido 178,88 m → 187,824 m = a reserva (187,82)
  { nome: "BTCC0541 (1,72 m/pç, loss 5%, 104 pç)", consumo: 1.72, loss: 5, grade: 104, mult: 1, esperado: 187.824 },
];

export type CasoCusto = {
  nome: string;
  /** preço por metro do tecido (R$/m). */
  preco: number;
  consumo: number;
  loss: number;
  /** custo = round(preco × consumo × (1 + loss/100), 2) — o do SQL (`_custo_linha`, numeric: meio centavo sobe). */
  esperado: number;
};

export const CASOS_CUSTO: CasoCusto[] = [
  { nome: "sem perda (10 × 2)", preco: 10, consumo: 2, loss: 0, esperado: 20 },
  // BTCC0541: 53,70 R$/kg ÷ 2,68 m/kg = 20,04 R$/m → 34,46 sem perda → 36,19 com 5% (= o custo do card)
  { nome: "BTCC0541 (20,04 R$/m × 1,72 × 1,05)", preco: 20.04, consumo: 1.72, loss: 5, esperado: 36.19 },
  { nome: "loss 18 (12 × 1,5 × 1,18 = 21,24)", preco: 12, consumo: 1.5, loss: 18, esperado: 21.24 },
  // meio centavo: o SQL (numeric) arredonda 1,005 para CIMA (1,01); o TS em ponto flutuante dá 1,00 — diferença documentada, dentro da tolerância
  { nome: "meio centavo (1 × 1,005 × 1) — SQL 1,01", preco: 1, consumo: 1.005, loss: 0, esperado: 1.01 },
  { nome: "preço 0 → custo 0", preco: 0, consumo: 1.72, loss: 5, esperado: 0 },
  { nome: "consumo 0 → custo 0", preco: 20.04, consumo: 0, loss: 5, esperado: 0 },
];

/** R-CD4: |TS − SQL| aceito por linha NO CUSTO (os metros não têm tolerância: são exatos a 1e-9). */
export const TOLERANCIA_CUSTO = 0.01;
