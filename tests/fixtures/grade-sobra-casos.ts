// Fixture ÚNICA da CONTA NOVA da grade PLANEJADA (frente E1, delta da sobra, desenho §13.1): o MESMO conjunto de casos roda no SQL
// (tests/integration/e1-sobra-regra.test.ts → public._e1_destrinchar / public._e1_sobra) e, na D4, no TS (`destrincharGrade` / `sobraDaProporcao`).
// Mexeu na regra = mexe nos dois lados E aqui.
//
// REGRA (§13.1): w' = w / mdc(pesos > 0) (só para a conta; a proporção gravada NUNCA é reduzida); S = Σ w'; k = floor(T / S); tamanho_i = w'_i × k
// para TODO tamanho da loja (peso 0 → 0); SOBRA = T − k·S = T mod S (0 ≤ sobra < S) e NÃO é repartida. Exemplo do dono: 74 em 1-2-3-3 → 8/16/24/24 = 72, sobram 2.
// Com 2-4-6-6 e 81: w' = 1-2-3-3, k = 9, sobra 0 (sem o mdc daria sobra 9 — por isso o mdc).
// SEM proporção inteira (todos os pesos 0, ou algum peso fracionário) a conta é a de sempre — o MAIOR RESTO sem sobra (`_split_maior_resto`/`splitMaiorResto`, que NÃO mudam):
// divisão por igual (regra do "Tamanho em") ou maior resto sobre os pesos fracionários; sobra = 0. T ≤ 0 → {} e sobra 0.
import { GRADE_6, GRADE_ARK, type TipoTamanho } from "./grade-unica-casos";
import type { Grade } from "@/lib/grade-proporcao";

export type CasoSobra = {
  nome: string;
  total: number;
  /** `modelos.proporcoes` do card (null = sem proporção gravada). */
  proporcoes: Record<string, number> | null;
  /** grade da loja (`tenant_config.tamanhos_grade`), na ordem gravada */
  tamanhos: string[];
  /** `modelos.tamanho_tipo` (null = legado = letra) */
  tipo: TipoTamanho;
  /** mapa tamanho → peças da conta NOVA, COM os tamanhos de peso 0 (`{}` quando T ≤ 0 ou a loja não tem tamanho) */
  esperado: Grade;
  /** T mod S (0 sem proporção inteira ou T ≤ 0) */
  sobra: number;
};

const zeros = (tamanhos: string[]): Grade => Object.fromEntries(tamanhos.map((t) => [t, 0]));
const com = (tamanhos: string[], pecas: Grade): Grade => ({ ...zeros(tamanhos), ...pecas });

const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };

export const CASOS_SOBRA: CasoSobra[] = [
  {
    nome: "BLUSA MARIENE: 74 em 1-2-3-3-0-0 → 8/16/24/24 (72), sobram 2 (o total digitado fica gravado em outro lugar)",
    total: 74,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 },
    sobra: 2,
  },
  {
    nome: "mdc: 81 em 2-4-6-6-0-0 → w' 1-2-3-3, k 9 → 9/18/27/27, sobra 0 (sem o mdc daria sobra 9)",
    total: 81,
    proporcoes: { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 9, "36|PP": 18, "38|P": 27, "40|M": 27, "42|G": 0, "44|GG": 0 },
    sobra: 0,
  },
  {
    nome: "mdc: 74 em 3-6-9-9-0-0 → igual à MARIENE (a proporção é 1-2-3-3 reduzida), sobram 2",
    total: 74,
    proporcoes: { "34|PPP": 3, "36|PP": 6, "38|P": 9, "40|M": 9, "42|G": 0, "44|GG": 0 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 },
    sobra: 2,
  },
  {
    nome: "104 em 1-2-3-3-2-1 (S = 12) → 8/16/24/24/16/8 = 96, sobram 8",
    total: 104,
    proporcoes: { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 2, "44|GG": 1 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 16, "44|GG": 8 },
    sobra: 8,
  },
  {
    nome: "total múltiplo de S: 90 em 1-2-3-3 → 10/20/30/30, sobra 0",
    total: 90,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30, "42|G": 0, "44|GG": 0 },
    sobra: 0,
  },
  {
    nome: "total menor que S: 5 em 1-2-3-3 (S = 9) → todos 0, sobram 5 (consequência literal da regra)",
    total: 5,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: zeros(GRADE_6),
    sobra: 5,
  },
  {
    nome: "empate puro: 7 em 1-1-1-1-1-1 (S = 6) → todos 1, sobra 1",
    total: 7,
    proporcoes: { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 1, "44|GG": 1 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 1, "44|GG": 1 },
    sobra: 1,
  },
  {
    nome: "vaga Ark: 100 em 2-2-1 (36, 38, 40; o resto da grade pesa 0) → 40/40/20, sobra 0",
    total: 100,
    proporcoes: { "36": 2, "38": 2, "40": 1, G: 0, M: 0, P: 0, "42": 0, "44": 0, GG: 0, PP: 0 },
    tamanhos: GRADE_ARK,
    tipo: "numero",
    esperado: { "36": 40, "38": 40, "40": 20, "42": 0, "44": 0, PP: 0, P: 0, M: 0, G: 0, GG: 0 },
    sobra: 0,
  },
  {
    nome: "vaga Ark: 101 em 2-2-1 → igual a 100 (40/40/20), sobra 1",
    total: 101,
    proporcoes: { "36": 2, "38": 2, "40": 1, G: 0, M: 0, P: 0, "42": 0, "44": 0, GG: 0, PP: 0 },
    tamanhos: GRADE_ARK,
    tipo: "numero",
    esperado: { "36": 40, "38": 40, "40": 20, "42": 0, "44": 0, PP: 0, P: 0, M: 0, G: 0, GG: 0 },
    sobra: 1,
  },
  {
    nome: "sem proporção, Tamanho em NÚMERO: 10 → 2/2/2/2/1/1 pela divisão por igual (maior resto), sem sobra",
    total: 10,
    proporcoes: {},
    tamanhos: GRADE_6,
    tipo: "numero",
    esperado: { "34|PPP": 2, "36|PP": 2, "38|P": 2, "40|M": 2, "42|G": 1, "44|GG": 1 },
    sobra: 0,
  },
  {
    nome: "chave LEGADA só-letra ('PPP', 'PP', 'P', 'M') numa grade N|L: vale como a cheia — mesmo resultado da MARIENE, sobram 2",
    total: 74,
    proporcoes: { PPP: 1, PP: 2, P: 3, M: 3 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 },
    sobra: 2,
  },
  {
    nome: "chave LEGADA só-número ('34', '36', '38', '40') numa grade N|L: idem",
    total: 74,
    proporcoes: { "34": 1, "36": 2, "38": 3, "40": 3 },
    tamanhos: GRADE_6,
    tipo: "numero",
    esperado: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24, "42|G": 0, "44|GG": 0 },
    sobra: 2,
  },
  {
    nome: "peso FRACIONÁRIO (0,5-1-1,5): cai no maior resto, sem sobra (10 → 2/3/5)",
    total: 10,
    proporcoes: { "34|PPP": 0.5, "36|PP": 1, "38|P": 1.5 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "34|PPP": 2, "36|PP": 3, "38|P": 5 }),
    sobra: 0,
  },
  {
    nome: "proporção só de zeros = sem proporção (regra do Tamanho em, divisão por igual, sem sobra)",
    total: 10,
    proporcoes: { "34|PPP": 0, "36|PP": 0, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 2, "36|PP": 2, "38|P": 2, "40|M": 2, "42|G": 1, "44|GG": 1 },
    sobra: 0,
  },
  {
    nome: "peso negativo vale 0: 5 em (-3, 2) → w' só no 36|PP (2/2 = 1), k = 5 → 36|PP 5, sobra 0",
    total: 5,
    proporcoes: { "34|PPP": -3, "36|PP": 2 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "36|PP": 5 }),
    sobra: 0,
  },
  {
    nome: "chave cheia com 0 NÃO cai na legada (a chave existe): 34|PPP=0 mesmo com 'PPP'=5 → 10 em só 36|PP",
    total: 10,
    proporcoes: { "34|PPP": 0, PPP: 5, "36|PP": 1 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "36|PP": 10 }),
    sobra: 0,
  },
  {
    nome: "total 0 → {} e sobra 0",
    total: 0,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {},
    sobra: 0,
  },
  {
    nome: "total negativo → {} e sobra 0",
    total: -5,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {},
    sobra: 0,
  },
  {
    nome: "grade da loja vazia → {} e sobra 0",
    total: 10,
    proporcoes: { "34|PPP": 1 },
    tamanhos: [],
    tipo: "letra",
    esperado: {},
    sobra: 0,
  },
];
