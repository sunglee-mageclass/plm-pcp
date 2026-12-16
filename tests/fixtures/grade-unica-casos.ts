// Fixture ÚNICA da conta da "grade única do card" (frente E1, desenho 5.1): o MESMO conjunto de casos roda no SQL
// (tests/integration/e1-grade-regra.test.ts → public._e1_destrinchar / _e1_fora_da_proporcao / _e1_atende_auto) e no TS
// (T7: `destrincharGrade`, `foraDaProporcao`; T9: `atendimentoDoBloco`). Mexeu na regra = mexe nos dois lados E aqui.
//
// REGRA (R1 do plano): o peso de cada tamanho é a proporção do card lida por `proporcaoDoTamanho` (chave cheia "34|PPP" → só-letra →
// só-número; src/lib/distribuicao-produto.ts:38); a conta é o método do maior resto (`_split_maior_resto` / `splitMaiorResto`:
// fração desc, depois CHAVE asc). Σ pesos dos tamanhos da loja = 0 ("sem proporção"): peso 1 só nos tamanhos do lado do "Tamanho em"
// (`tamanhosDoTipo(grade, tipoDoProduto(tipo))` — o `tamanhosVisiveisLista` do Planejamento) e 0 nos demais. O resultado SEMPRE traz TODOS
// os tamanhos da loja (os de peso 0 aparecem com 0). total <= 0 → {}.
//
// ARITMÉTICA = EXATA (inteiros): a fração de cada tamanho é (total × peso) mod Σpesos sobre Σpesos. HISTÓRICO: até a T7 o `splitMaiorResto` de src/lib/produto-acabado.ts
// comparava frações em ponto flutuante e errava o desempate em ~1% dos casos de peso inteiro (medido em 6.000 casos aleatórios: 72 divergiam do banco; o banco
// concorda com a conta exata em 6.000/6.000). A T7 o trocou por aritmética exata (BigInt) e o TS agora o REUSA (`destrincharGrade` → `splitMaiorResto`); o caso
// "1000 em 1-4-7" abaixo é a trava dessa troca (em ponto flutuante daria 83/333/584). Fica FORA da fixture o empate de fração de dízima
// (não-terminante) entre numeradores de um lado e do outro de Σ — peso fracionário (0,5 e 5 sobre Σ 9) ou peso inteiro alto com total pequeno (4 em 0-7-1-4):
// o numeric do Postgres arredonda cada quociente numa escala que depende do 1º dígito e pode decidir o empate antes da chave (registrado como limite em
// e1-grade-regra.test.ts; medido: 21 de 11.987 sorteios com pesos 0–12 e total ≤ 40; 0 de 8.800 nas 22 formas de proporção REAIS da cópia × totais 1..400, e os
// dados reais só têm pesos inteiros — 0 fracionários em 4.169 valores de `modelos.proporcoes` + `plan_tecido_slots.proporcoes` na cópia de 15/dez).
//
// DELTA DA SOBRA (D4, §13.1): `CASOS_GRADE_UNICA` abaixo é a fixture do MAIOR RESTO (TS `destrincharMaiorResto` ⇄ SQL `_e1_destrinchar_mr`); a conta NOVA (a sobra não é repartida)
// tem a fixture própria `tests/fixtures/grade-sobra-casos.ts`. `CASOS_FORA_DA_PROPORCAO` roda sobre a conta NOVA (o "fora" lê `destrincharGrade`): os 3 casos que o sistema tinha
// repartido (74 = 8/16/25/25, 91 = 10/20/31/30) passam a `esperado: true` — o nome mantém o "dentro" original para o teste do SQL (e1-grade-regra, ESPERADO_COM_A_SOBRA) casar por nome.
//
// ORDEM DO EMPATE = a da chave em ordem de bytes (code unit): no SQL ela vem do collation do banco (ICU en_US na cópia/produção); a prova de
// que as chaves REAIS (grade da loja + chaves de proporções) ordenam igual nos dois está em e1-grade-regra.test.ts ("collation"). Chave
// sintética com letra minúscula/pontuação rara pode divergir (registrado como limite no mesmo teste) — por isso NENHUM caso daqui as usa.
export type TipoTamanho = "letra" | "numero" | null;

export type CasoGradeUnica = {
  nome: string;
  total: number;
  /** `modelos.proporcoes` do card (null = sem proporção gravada). Só números: valor não numérico é testado à parte, só no SQL. */
  proporcoes: Record<string, number> | null;
  /** grade da loja (`tenant_config.tamanhos_grade`), na ordem gravada */
  tamanhos: string[];
  /** `modelos.tamanho_tipo` (null = legado = letra) */
  tipo: TipoTamanho;
  /** mapa tamanho → peças, COM os tamanhos de peso 0 */
  esperado: Record<string, number>;
};

export const GRADE_6 = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
/** Ark Store: itens SOLTOS (número e letra misturados, sem par). */
export const GRADE_ARK = ["36", "38", "40", "42", "44", "PP", "P", "M", "G", "GG"];

const zeros = (tamanhos: string[]): Record<string, number> => Object.fromEntries(tamanhos.map((t) => [t, 0]));
/** `zeros(tamanhos)` com as peças dadas por cima — mantém a ordem da grade da loja. */
const com = (tamanhos: string[], pecas: Record<string, number>): Record<string, number> => ({ ...zeros(tamanhos), ...pecas });

export const CASOS_GRADE_UNICA: CasoGradeUnica[] = [
  {
    nome: "BLUSA MARIENE: 74 em 1-2-3-3-0-0 (o resto vai aos dois de maior fração, 38|P e 40|M)",
    total: 74,
    proporcoes: { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 },
  },
  {
    nome: "104 em 1-2-3-3-2-1 (9/17/26/26/17/9: o resto vai às duas pontas, fração .667)",
    total: 104,
    proporcoes: { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 2, "44|GG": 1 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 9, "36|PP": 17, "38|P": 26, "40|M": 26, "42|G": 17, "44|GG": 9 },
  },
  {
    nome: "1000 em 1-2-3-3-2-1 (resto 2 aos de fração .667: 36|PP e 42|G)",
    total: 1000,
    proporcoes: { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 2, "44|GG": 1 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 83, "36|PP": 167, "38|P": 250, "40|M": 250, "42|G": 167, "44|GG": 83 },
  },
  {
    nome: "total 1 em 1-2-3-3: a única peça vai ao menor empate da maior fração (38|P antes de 40|M)",
    total: 1,
    proporcoes: { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "38|P": 1 }),
  },
  {
    nome: "empate puro: 7 em 1-1-1-1-1-1 (a peça que sobra vai ao menor pela chave: 34|PPP)",
    total: 7,
    proporcoes: { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 1, "44|GG": 1 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 2, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 1, "44|GG": 1 },
  },
  {
    nome: "empate puro: 8 em 1-1-1-1-1-1 (duas peças sobram: 34|PPP e 36|PP)",
    total: 8,
    proporcoes: { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 1, "44|GG": 1 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 2, "36|PP": 2, "38|P": 1, "40|M": 1, "42|G": 1, "44|GG": 1 },
  },
  {
    nome: "empate de fração com pesos DIFERENTES: 6 em 1-3 (1,5 e 4,5 → a sobra vai à menor chave)",
    total: 6,
    proporcoes: { "34|PPP": 1, "36|PP": 3 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "34|PPP": 2, "36|PP": 4 }),
  },
  {
    nome:
      "empate EXATO de fração com pesos diferentes: 1000 em 1-4-7 (as 3 frações valem 1/3; a sobra vai à menor chave, 34|PPP) — a divisão em ponto flutuante erra este desempate",
    total: 1000,
    proporcoes: { "34|PPP": 1, "36|PP": 4, "38|P": 7 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "34|PPP": 84, "36|PP": 333, "38|P": 583 }),
  },
  {
    nome: "sem proporção, Tamanho em NÚMERO, grade com par N|L: todos os 6 pesam 1 (10 → 2/2/2/2/1/1)",
    total: 10,
    proporcoes: {},
    tamanhos: GRADE_6,
    tipo: "numero",
    esperado: { "34|PPP": 2, "36|PP": 2, "38|P": 2, "40|M": 2, "42|G": 1, "44|GG": 1 },
  },
  {
    nome: "sem proporção, Tamanho em LETRA, grade com par N|L: igual ao número (o par tem os dois lados)",
    total: 10,
    proporcoes: null,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 2, "36|PP": 2, "38|P": 2, "40|M": 2, "42|G": 1, "44|GG": 1 },
  },
  {
    nome: "sem proporção, Ark em LETRA: só os 5 tamanhos de letra (7 → resto por chave: G, GG; depois M, P, PP)",
    total: 7,
    proporcoes: null,
    tamanhos: GRADE_ARK,
    tipo: "letra",
    esperado: { "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 2, GG: 2 },
  },
  {
    nome: "sem proporção, Ark em NÚMERO: só os 5 numerados (7 → 36 e 38 levam a sobra)",
    total: 7,
    proporcoes: {},
    tamanhos: GRADE_ARK,
    tipo: "numero",
    esperado: { "36": 2, "38": 2, "40": 1, "42": 1, "44": 1, PP: 0, P: 0, M: 0, G: 0, GG: 0 },
  },
  {
    nome: "sem proporção, Tamanho em NULO (legado) = letra: igual ao Ark em letra",
    total: 7,
    proporcoes: null,
    tamanhos: GRADE_ARK,
    tipo: null,
    esperado: { "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 2, GG: 2 },
  },
  {
    nome: "proporção só de zeros = sem proporção (cai na regra do Tamanho em)",
    total: 10,
    proporcoes: { "34|PPP": 0, "36|PP": 0, "38|P": 0, "40|M": 0, "42|G": 0, "44|GG": 0 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 2, "36|PP": 2, "38|P": 2, "40|M": 2, "42|G": 1, "44|GG": 1 },
  },
  {
    nome: "proporção só em chave FORA da grade (Σ sobre os tamanhos da loja = 0): cai na regra do Tamanho em, não reparte igual",
    total: 7,
    proporcoes: { "99|XX": 5 },
    tamanhos: GRADE_ARK,
    tipo: "letra",
    esperado: { "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 2, GG: 2 },
  },
  {
    nome: "vaga Ark: 100 em 2-2-1 (36, 38, 40; o resto da grade pesa 0)",
    total: 100,
    proporcoes: { "36": 2, "38": 2, "40": 1, G: 0, M: 0, P: 0, "42": 0, "44": 0, GG: 0, PP: 0 },
    tamanhos: GRADE_ARK,
    tipo: "numero",
    esperado: { "36": 40, "38": 40, "40": 20, "42": 0, "44": 0, PP: 0, P: 0, M: 0, G: 0, GG: 0 },
  },
  {
    nome: "Ark com proporção só em letras: 12 em PP1 P2 M2 G1",
    total: 12,
    proporcoes: { PP: 1, P: 2, M: 2, G: 1 },
    tamanhos: GRADE_ARK,
    tipo: "letra",
    esperado: { "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 2, P: 4, M: 4, G: 2, GG: 0 },
  },
  {
    nome: "total 0 → {} (nada a destrinchar)",
    total: 0,
    proporcoes: { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {},
  },
  {
    nome: "total negativo → {}",
    total: -5,
    proporcoes: null,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {},
  },
  {
    nome: "grade da loja vazia → {}",
    total: 10,
    proporcoes: { "34|PPP": 1 },
    tamanhos: [],
    tipo: "letra",
    esperado: {},
  },
  {
    nome: "chave LEGADA só-letra numa grade N|L ('PPP', 'PP', 'P', 'M'): vale como a cheia — mesmo resultado da MARIENE",
    total: 74,
    proporcoes: { PPP: 1, PP: 2, P: 3, M: 3 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 },
  },
  {
    nome: "chave LEGADA só-número ('34', '36', '38', '40') numa grade N|L: idem",
    total: 74,
    proporcoes: { "34": 1, "36": 2, "38": 3, "40": 3 },
    tamanhos: GRADE_6,
    tipo: "numero",
    esperado: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 },
  },
  {
    nome: "chave cheia com 0 NÃO cai na legada (a chave existe): 34|PPP=0 mesmo com 'PPP'=5",
    total: 10,
    proporcoes: { "34|PPP": 0, PPP: 5, "36|PP": 1 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "36|PP": 10 }),
  },
  {
    nome: "peso negativo vale 0",
    total: 5,
    proporcoes: { "34|PPP": -3, "36|PP": 2 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "36|PP": 5 }),
  },
  {
    nome: "peso fracionário: 4 em 0,5-1,5 → 1/3",
    total: 4,
    proporcoes: { "34|PPP": 0.5, "36|PP": 1.5 },
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: com(GRADE_6, { "34|PPP": 1, "36|PP": 3 }),
  },
];

// ---------------------------------------------------------------------------------------------------------------------------------
// "Fora da proporção": total > 0 E o mapa gravado (tamanho ausente = 0) ≠ o que a conta única dá. Mesmos argumentos da conta.
export type CasoForaDaProporcao = {
  nome: string;
  grades: Record<string, number> | null;
  total: number;
  proporcoes: Record<string, number> | null;
  tamanhos: string[];
  tipo: TipoTamanho;
  esperado: boolean;
};

const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };

export const CASOS_FORA_DA_PROPORCAO: CasoForaDaProporcao[] = [
  {
    nome: "10/20/30/31 em 1-2-3-3 (91 peças, mão fora da conta): FORA",
    grades: { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 31 },
    total: 91,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: true,
  },
  {
    nome: "10/20/31/30 em 1-2-3-3 (a conta certa de 91): dentro",
    grades: { "34|PPP": 10, "36|PP": 20, "38|P": 31, "40|M": 30 },
    total: 91,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: true, // DELTA DA SOBRA: a conta de 91 agora é 10/20/30/30 (sobra 1) — o maior resto 10/20/31/30 que o sistema repartia passa a ser "fora"
  },
  {
    nome: "MARIENE corrigida (8/16/25/25/0/0 de 74): dentro",
    grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 },
    total: 74,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: true, // DELTA DA SOBRA: a conta de 74 agora é 8/16/24/24 (sobram 2) — 8/16/25/25 (o maior resto de 15/dez) é "fora"; no Sheet vira o aviso "não se encaixa"
  },
  {
    nome: "MARIENE de hoje (261/261/174/174/87/87 com total 74): FORA",
    grades: { "34|PPP": 261, "36|PP": 261, "38|P": 174, "40|M": 174, "42|G": 87, "44|GG": 87 },
    total: 74,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: true,
  },
  {
    nome: "tamanho de peso 0 AUSENTE no gravado = 0: dentro",
    grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25 },
    total: 74,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: true, // DELTA DA SOBRA: idem (8/16/25/25 com 42|G e 44|GG ausentes) — o ausente = 0 continua valendo, mas a conta de 74 é 8/16/24/24
  },
  {
    nome: "total 0 → nunca fora (mesmo com grade qualquer gravada)",
    grades: { "34|PPP": 5, "36|PP": 5 },
    total: 0,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: false,
  },
  {
    nome: "total > 0 sem nada gravado (null): FORA",
    grades: null,
    total: 10,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: true,
  },
  {
    nome: "soma do gravado ≠ total (8/16/25/24 = 73 de 74): FORA",
    grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 24 },
    total: 74,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: true,
  },
  {
    nome: "peça gravada num tamanho que a conta não usa (fora da grade da loja): FORA",
    grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "99|XX": 1 },
    total: 74,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: true,
  },
  {
    nome: "sem proporção, Ark em LETRA, 7 peças na conta (PP1 P1 M1 G2 GG2): dentro",
    grades: { PP: 1, P: 1, M: 1, G: 2, GG: 2 },
    total: 7,
    proporcoes: null,
    tamanhos: GRADE_ARK,
    tipo: "letra",
    esperado: false,
  },
  {
    nome: "sem proporção, Ark em LETRA, peça num tamanho numerado (do outro lado): FORA",
    grades: { "36": 1, PP: 1, P: 1, M: 1, G: 2, GG: 1 },
    total: 7,
    proporcoes: null,
    tamanhos: GRADE_ARK,
    tipo: "letra",
    esperado: true,
  },
];

// ---------------------------------------------------------------------------------------------------------------------------------
// "Atende a" (forro/Tecido 2… × cores do Tecido 1): espelho de `atendimentoDoBloco` (src/lib/plan-tecido/atendimento.ts:34) com as chaves já
// resolvidas. `t1` na ordem do Tecido 1; `bloco` na ordem das cores do bloco; `atende` = lista à mão (array, MESMO vazio) ou null/ausente
// (automático). Resultado: { chave da cor do bloco → chaves das cores do T1 que ela atende, na ordem do T1 } — toda cor do bloco aparece.
export type CorT1 = { k: string; cor_id: string | null };
export type CorBloco = { k: string; cor_id: string | null; atende?: string[] | null };

export type CasoAtende = {
  nome: string;
  t1: CorT1[];
  bloco: CorBloco[];
  esperado: Record<string, string[]>;
};

export const CASOS_ATENDE: CasoAtende[] = [
  {
    nome: "automático pela cor base: cada cor do bloco atende as do T1 de mesma cor, na ordem do T1",
    t1: [
      { k: "v1", cor_id: "azul" },
      { k: "v2", cor_id: "verde" },
      { k: "v3", cor_id: "azul" },
    ],
    bloco: [
      { k: "f1", cor_id: "azul", atende: null },
      { k: "f2", cor_id: "verde" },
    ],
    esperado: { f1: ["v1", "v3"], f2: ["v2"] },
  },
  {
    nome: "manual vence: f1 escolheu v2 (de outra cor); o automático de f2 (verde) não leva a v2 já servida; v1 fica sem forro",
    t1: [
      { k: "v1", cor_id: "azul" },
      { k: "v2", cor_id: "verde" },
    ],
    bloco: [
      { k: "f1", cor_id: "azul", atende: ["v2"] },
      { k: "f2", cor_id: "verde", atende: null },
    ],
    esperado: { f1: ["v2"], f2: [] },
  },
  {
    nome: "manual vazio ([]) também é à mão: a cor não atende nada nem ganha o automático da cor base",
    t1: [{ k: "v1", cor_id: "azul" }],
    bloco: [{ k: "f1", cor_id: "azul", atende: [] }],
    esperado: { f1: [] },
  },
  {
    nome: "2 cores do bloco com a mesma cor base → só a 1ª leva (a cor do T1 é servida por no máximo 1)",
    t1: [{ k: "v1", cor_id: "azul" }],
    bloco: [
      { k: "f1", cor_id: "azul" },
      { k: "f2", cor_id: "azul" },
    ],
    esperado: { f1: ["v1"], f2: [] },
  },
  {
    nome: "cor do T1 nunca 2×: duas à mão pedindo a v1 → vale a 1ª do bloco; a 2ª só leva o que sobrou",
    t1: [
      { k: "v1", cor_id: "azul" },
      { k: "v2", cor_id: "verde" },
    ],
    bloco: [
      { k: "f1", cor_id: "azul", atende: ["v1"] },
      { k: "f2", cor_id: "verde", atende: ["v1", "v2"] },
    ],
    esperado: { f1: ["v1"], f2: ["v2"] },
  },
  {
    nome: "ordem do BLOCO decide o manual (f2 vem antes de f1 no bloco): f2 leva a v1",
    t1: [{ k: "v1", cor_id: "azul" }],
    bloco: [
      { k: "f2", cor_id: "verde", atende: ["v1"] },
      { k: "f1", cor_id: "azul", atende: ["v1"] },
    ],
    esperado: { f2: ["v1"], f1: [] },
  },
  {
    nome: "lista à mão: o resultado sai na ordem do T1, não na ordem em que foi escolhida",
    t1: [
      { k: "v1", cor_id: "azul" },
      { k: "v2", cor_id: "verde" },
      { k: "v3", cor_id: "preto" },
    ],
    bloco: [{ k: "f1", cor_id: "azul", atende: ["v3", "v1"] }],
    esperado: { f1: ["v1", "v3"] },
  },
  {
    nome: "chave à mão que não é do T1 é ignorada (não vira atendimento nem derruba o resto da lista)",
    t1: [{ k: "v1", cor_id: "azul" }],
    bloco: [{ k: "f1", cor_id: "azul", atende: ["zzz", "v1"] }],
    esperado: { f1: ["v1"] },
  },
  {
    nome: "cor do bloco sem par no T1 → lista vazia (a cor aparece mesmo assim)",
    t1: [{ k: "v1", cor_id: "azul" }],
    bloco: [
      { k: "f1", cor_id: "preto" },
      { k: "f2", cor_id: "azul" },
    ],
    esperado: { f1: [], f2: ["v1"] },
  },
  {
    nome: "cor sem cor base (null) nunca é atendida/atende pelo automático; só à mão",
    t1: [
      { k: "v1", cor_id: null },
      { k: "v2", cor_id: "azul" },
    ],
    bloco: [
      { k: "f1", cor_id: null },
      { k: "f2", cor_id: "azul" },
      { k: "f3", cor_id: null, atende: ["v1"] },
    ],
    esperado: { f1: [], f2: ["v2"], f3: ["v1"] },
  },
  {
    nome: "T1 vazio e bloco vazio → {}",
    t1: [],
    bloco: [],
    esperado: {},
  },
  {
    nome: "T1 vazio com cores no bloco → cada uma com lista vazia",
    t1: [],
    bloco: [{ k: "f1", cor_id: "azul" }],
    esperado: { f1: [] },
  },
];

// ---------------------------------------------------------------------------------------------------------------------------------
// P1 = A (desenho 9): REDISTRIBUIÇÃO POR LOJA de UMA cor do Tecido 1 quando o Planejamento muda o total/tamanhos da cor (`_e1_dist_refazer`, banco; T8 usa a MESMA
// fixture no TS). Regra: o pç de cada loja é a SOMA das células `grades` dela; o total novo é repartido entre as lojas na proporção desses pç (maior resto: fração desc,
// depois chave asc — a mesma `_split_maior_resto`); cada loja vira `{ base: ⌊pc ÷ Σ dos pesos da conta única⌋, pc, grades: conta única de `pc` (só células > 0), manuais: [] }`
// (célula corrigida à mão se perde); loja com pç 0 some; total <= 0 ou nenhuma loja com peça = {}. Σ dos pesos = o de `_e1_pesos` (sem proporção: cada tamanho do lado pesa 1).
export type DistLojaEntrada = { base?: number; pc?: number; grades?: Record<string, number>; manuais?: string[] };
export type DistLojaRefeita = { base: number; pc: number; grades: Record<string, number>; manuais: string[] };

export type CasoDistRefazer = {
  nome: string;
  /** `plan_tecido_variantes.distribuicao` da cor: { "<loja>": { base, grades, manuais, pc? } } (formato antigo OU o novo com `pc`) */
  dist: Record<string, DistLojaEntrada> | null;
  /** o pç NOVO da cor (o do card) */
  total: number;
  proporcoes: Record<string, number> | null;
  tamanhos: string[];
  tipo: TipoTamanho;
  esperado: Record<string, DistLojaRefeita>;
};

const P1111 = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
const q4 = (n: number): Record<string, number> => ({ "34|PPP": n, "36|PP": n, "38|P": n, "40|M": n });

export const CASOS_DIST_REFAZER: CasoDistRefazer[] = [
  {
    nome: "AZUL 100 = A 60 / B 40 → 120 = A 72 / B 48 (proporção 1-1-1-1: cada loja só muda de escala)",
    dist: { A: { base: 15, grades: q4(15), manuais: [] }, B: { base: 10, grades: q4(10), manuais: [] } },
    total: 120,
    proporcoes: P1111,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {
      A: { base: 18, pc: 72, grades: q4(18), manuais: [] },
      B: { base: 12, pc: 48, grades: q4(12), manuais: [] },
    },
  },
  {
    nome: "pç da loja que não é múltiplo de Σprop (1-2-3-3, Σ 9): 100 = A 60 / B 40 fica 60 / 40; a conta única põe o resto nas maiores frações",
    dist: {
      A: { base: 7, grades: { "34|PPP": 7, "36|PP": 13, "38|P": 20, "40|M": 20 }, manuais: [] },
      B: { base: 4, grades: { "34|PPP": 5, "36|PP": 9, "38|P": 13, "40|M": 13 }, manuais: [] },
    },
    total: 100,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {
      A: { base: 6, pc: 60, grades: { "34|PPP": 7, "36|PP": 13, "38|P": 20, "40|M": 20 }, manuais: [] },
      B: { base: 4, pc: 40, grades: { "34|PPP": 5, "36|PP": 9, "38|P": 13, "40|M": 13 }, manuais: [] },
    },
  },
  {
    nome: "total que não divide pelas lojas: 100 = A 70 / B 30 → 101 = A 71 / B 30 (o resto vai à maior fração, a loja A)",
    dist: {
      A: { base: 8, grades: { "34|PPP": 8, "36|PP": 16, "38|P": 23, "40|M": 23 }, manuais: [] },
      B: { base: 3, grades: { "34|PPP": 3, "36|PP": 7, "38|P": 10, "40|M": 10 }, manuais: [] },
    },
    total: 101,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {
      A: { base: 7, pc: 71, grades: { "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 23 }, manuais: [] },
      B: { base: 3, pc: 30, grades: { "34|PPP": 3, "36|PP": 7, "38|P": 10, "40|M": 10 }, manuais: [] },
    },
  },
  {
    nome: "loja com célula corrigida à mão: a correção se perde (manuais zera) e o pç da loja vira a conta única",
    dist: {
      A: { base: 15, grades: { "34|PPP": 20, "36|PP": 10, "38|P": 15, "40|M": 15 }, manuais: ["34|PPP", "36|PP"] },
      B: { base: 10, grades: q4(10), manuais: [] },
    },
    total: 100,
    proporcoes: P1111,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {
      A: { base: 15, pc: 60, grades: q4(15), manuais: [] },
      B: { base: 10, pc: 40, grades: q4(10), manuais: [] },
    },
  },
  {
    nome: "total encolhe: 100 = A 60 / B 40 → 90 = A 54 / B 36 (A 54 ÷ 4 = 13,5: o resto vai às 2 primeiras chaves)",
    dist: { A: { base: 15, grades: q4(15), manuais: [] }, B: { base: 10, grades: q4(10), manuais: [] } },
    total: 90,
    proporcoes: P1111,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {
      A: { base: 13, pc: 54, grades: { "34|PPP": 14, "36|PP": 14, "38|P": 13, "40|M": 13 }, manuais: [] },
      B: { base: 9, pc: 36, grades: q4(9), manuais: [] },
    },
  },
  {
    nome: "total 0 → distribuição vazia (nenhuma loja fica)",
    dist: { A: { base: 15, grades: q4(15), manuais: [] }, B: { base: 10, grades: q4(10), manuais: [] } },
    total: 0,
    proporcoes: P1111,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {},
  },
  {
    nome: "loja com pç 0 some: só a A (100 → 120) fica",
    dist: { A: { base: 25, grades: q4(25), manuais: [] }, B: { base: 0, grades: {}, manuais: [] } },
    total: 120,
    proporcoes: P1111,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: { A: { base: 30, pc: 120, grades: q4(30), manuais: [] } },
  },
  {
    nome: "nenhuma loja com peça (Σ pç = 0) → {} (nada a manter; o pç da cor segue o do card)",
    dist: { A: { base: 5, grades: {}, manuais: [] } },
    total: 50,
    proporcoes: P1111,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {},
  },
  {
    nome: "sem proporção (letra, 6 tamanhos de peso 1): 100 = A 60 / B 40 fica 60 / 40; B 40 ÷ 6 = 6,67 → as 4 primeiras chaves levam o resto",
    dist: {
      A: { base: 10, grades: { "34|PPP": 10, "36|PP": 10, "38|P": 10, "40|M": 10, "42|G": 10, "44|GG": 10 }, manuais: [] },
      B: { base: 6, grades: { "34|PPP": 7, "36|PP": 7, "38|P": 7, "40|M": 7, "42|G": 6, "44|GG": 6 }, manuais: [] },
    },
    total: 100,
    proporcoes: null,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {
      A: { base: 10, pc: 60, grades: { "34|PPP": 10, "36|PP": 10, "38|P": 10, "40|M": 10, "42|G": 10, "44|GG": 10 }, manuais: [] },
      B: { base: 6, pc: 40, grades: { "34|PPP": 7, "36|PP": 7, "38|P": 7, "40|M": 7, "42|G": 6, "44|GG": 6 }, manuais: [] },
    },
  },
  {
    nome: "3 lojas de 10 e total 7 (2,33 cada → A leva o resto pela chave); pç menor que Σprop = base 0 e as primeiras chaves levam 1",
    dist: { A: { base: 3, grades: { "34|PPP": 3, "36|PP": 3, "38|P": 2, "40|M": 2 }, manuais: [] }, B: { base: 3, grades: { "34|PPP": 3, "36|PP": 3, "38|P": 2, "40|M": 2 }, manuais: [] }, C: { base: 3, grades: { "34|PPP": 3, "36|PP": 3, "38|P": 2, "40|M": 2 }, manuais: [] } },
    total: 7,
    proporcoes: P1111,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {
      A: { base: 0, pc: 3, grades: { "34|PPP": 1, "36|PP": 1, "38|P": 1 }, manuais: [] },
      B: { base: 0, pc: 2, grades: { "34|PPP": 1, "36|PP": 1 }, manuais: [] },
      C: { base: 0, pc: 2, grades: { "34|PPP": 1, "36|PP": 1 }, manuais: [] },
    },
  },
  {
    nome: "formato novo (com `pc`) entra e sai igual: a conta lê as células, não o pc gravado",
    dist: { A: { base: 18, pc: 999, grades: q4(18), manuais: [] }, B: { base: 12, pc: 1, grades: q4(12), manuais: [] } },
    total: 120,
    proporcoes: P1111,
    tamanhos: GRADE_6,
    tipo: "letra",
    esperado: {
      A: { base: 18, pc: 72, grades: q4(18), manuais: [] },
      B: { base: 12, pc: 48, grades: q4(12), manuais: [] },
    },
  },
];
