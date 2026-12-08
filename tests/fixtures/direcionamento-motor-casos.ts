// Fixtures do motor de regras do Direcionamento (T2). FIXAM a NOSSA definição (spec §3.2/§3.10/§7) — não existe oráculo externo
// (decisão do dono, 07/dez: a leitura da proporção foi PROJETADA, não portada do engine.js). A correção final é o julgamento do
// dono na prévia 5190; mexer na regra = mexer aqui junto.
import type { PlanoLoja } from "@/lib/direcionamento-plano";
import type { ParamsLeitura } from "@/lib/direcionamento/tipos";

export const TAM6 = ["PPP", "PP", "P", "M", "G", "GG"];
export const TAM6_NUM = ["34", "36", "38", "40", "42", "44"];
export const LEITURA: ParamsLeitura = { margem: 3, limiar: 0.08, opcao4x: true };

// ─── (a) leitura da proporção ────────────────────────────────────────────────────────────────────────────────────────────

export type CasoLeitura = {
  nome: string;
  /** peças por tamanho, na ordem de TAM6 (0 = não veio). */
  grade: number[];
  params?: ParamsLeitura;
  esperado: { proporcao: number[]; foraDoPadrao: boolean; opcoes?: number[][]; metodo?: string };
};

export const CASOS_LEITURA: CasoLeitura[] = [
  {
    nome: "9-10-21-22-9-10 → 1-1-2-2-1-1",
    grade: [9, 10, 21, 22, 9, 10],
    esperado: { proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "4-6-7-8-4-4 → 1-1-2-2-1-1",
    grade: [4, 6, 7, 8, 4, 4],
    esperado: { proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "grade exata 10-10-20-20-10-10",
    grade: [10, 10, 20, 20, 10, 10],
    esperado: { proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "< 4 tamanhos → 1 para cada que veio (1-1-1)",
    grade: [0, 0, 5, 5, 5, 0],
    esperado: { proporcao: [0, 0, 1, 1, 1, 0], foraDoPadrao: false, metodo: "poucos" },
  },
  {
    nome: "< 4 tamanhos não contíguos",
    grade: [7, 0, 0, 3, 0, 9],
    esperado: { proporcao: [1, 0, 0, 1, 0, 1], foraDoPadrao: false, metodo: "poucos" },
  },
  {
    nome: "1 tamanho só",
    grade: [0, 0, 0, 12, 0, 0],
    esperado: { proporcao: [0, 0, 0, 1, 0, 0], foraDoPadrao: false, metodo: "poucos" },
  },
  {
    nome: "grade vazia",
    grade: [0, 0, 0, 0, 0, 0],
    esperado: { proporcao: [0, 0, 0, 0, 0, 0], foraDoPadrao: false, metodo: "vazia" },
  },
  {
    nome: "PPP não veio (5 tamanhos) mantém a dupla central dobrada",
    grade: [0, 5, 10, 11, 5, 5],
    esperado: { proporcao: [0, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "2ª opção da ordem de teste: PP+P+M dobrados",
    grade: [10, 20, 20, 20, 10, 10],
    esperado: { proporcao: [1, 2, 2, 2, 1, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "3ª opção: P+M+G dobrados",
    grade: [10, 10, 20, 20, 20, 10],
    esperado: { proporcao: [1, 1, 2, 2, 2, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "4ª opção: PP+P+M+G dobrados",
    grade: [10, 20, 20, 20, 20, 10],
    esperado: { proporcao: [1, 2, 2, 2, 2, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "5ª opção: só M dobrado",
    grade: [10, 10, 10, 20, 10, 10],
    esperado: { proporcao: [1, 1, 1, 2, 1, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "6ª opção: só P dobrado",
    grade: [10, 10, 20, 10, 10, 10],
    esperado: { proporcao: [1, 1, 2, 1, 1, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "LOTE PAREJO pequeno (todos iguais) → 1-1-2-2-1-1, sem aviso (ponto assumido do spec §7)",
    grade: [3, 3, 3, 3, 3, 3],
    esperado: { proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "parelho" },
  },
  {
    nome: "LOTE PAREJO grande → 1-1-2-2-1-1",
    grade: [10, 10, 10, 10, 10, 10],
    esperado: { proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "parelho" },
  },
  {
    nome: "lote parelho com ruído dentro da margem (maior − menor ≤ 3)",
    grade: [9, 10, 10, 11, 10, 9],
    esperado: { proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "parelho" },
  },
  {
    nome: "lote parelho grande: ruído de 5 peças em ~100 (≤ limiar da média)",
    grade: [100, 103, 98, 101, 99, 100],
    esperado: { proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "parelho" },
  },
  {
    nome: "parelho com tamanho que não veio (PPP): só os que vieram, dupla central dobrada",
    grade: [0, 8, 8, 8, 8, 8],
    esperado: { proporcao: [0, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "parelho" },
  },
  {
    nome: "busca genérica acha 1-1-4-4-1-1 (4x ligado)",
    grade: [10, 10, 40, 40, 10, 10],
    esperado: { proporcao: [1, 1, 4, 4, 1, 1], foraDoPadrao: false, metodo: "generica" },
  },
  {
    nome: "busca genérica acha 1-2-3-3-2-1 (montanha)",
    grade: [10, 20, 30, 30, 20, 10],
    esperado: { proporcao: [1, 2, 3, 3, 2, 1], foraDoPadrao: false, metodo: "generica" },
  },
  {
    nome: "FORA DO PADRÃO (erro relativo > limiar): sinaliza + opção 4x",
    grade: [1, 12, 2, 9, 1, 15],
    esperado: {
      proporcao: [1, 1, 2, 2, 1, 1],
      foraDoPadrao: true,
      opcoes: [
        [1, 1, 2, 2, 1, 1],
        [1, 1, 4, 4, 1, 1],
      ],
      metodo: "fora",
    },
  },
  {
    nome: "FORA DO PADRÃO com a opção 4x desligada: só o padrão da marca",
    grade: [1, 12, 2, 9, 1, 15],
    params: { margem: 3, limiar: 0.08, opcao4x: false },
    esperado: {
      proporcao: [1, 1, 2, 2, 1, 1],
      foraDoPadrao: true,
      opcoes: [[1, 1, 2, 2, 1, 1]],
      metodo: "fora",
    },
  },
  {
    nome: "opção 4x desligada: a busca genérica não passa de peso 2 → 10-10-40-40-10-10 vira fora do padrão",
    grade: [10, 10, 40, 40, 10, 10],
    params: { margem: 3, limiar: 0.08, opcao4x: false },
    esperado: {
      proporcao: [1, 1, 2, 2, 1, 1],
      foraDoPadrao: true,
      opcoes: [[1, 1, 2, 2, 1, 1]],
      metodo: "fora",
    },
  },
  {
    nome: "margem 0 é mais rígida: 9-10-21-22-9-10 deixa de fechar no padrão",
    grade: [9, 10, 21, 22, 9, 10],
    params: { margem: 0, limiar: 0.08, opcao4x: true },
    esperado: {
      proporcao: [1, 1, 2, 2, 1, 1],
      foraDoPadrao: true,
      opcoes: [
        [1, 1, 2, 2, 1, 1],
        [1, 1, 4, 4, 1, 1],
      ],
      metodo: "fora",
    },
  },
  {
    nome: "marca cabe na margem mas o erro relativo recusa (0,25 > 0,08) e a busca genérica não acha exato → fora",
    grade: [2, 2, 12, 12, 2, 2],
    esperado: {
      proporcao: [1, 1, 2, 2, 1, 1],
      foraDoPadrao: true,
      opcoes: [
        [1, 1, 2, 2, 1, 1],
        [1, 1, 4, 4, 1, 1],
      ],
      metodo: "fora",
    },
  },
  {
    nome: "limiar 1 desliga o teste do erro relativo: a mesma grade passa pelo padrão da marca",
    grade: [2, 2, 12, 12, 2, 2],
    params: { margem: 3, limiar: 1, opcao4x: true },
    esperado: { proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, metodo: "marca" },
  },
  {
    nome: "NÍVEL 3 só com proporção EXATA: 1-2-3-3-2-1 aproximado (5-10-15-14-10-5) não passa pela busca genérica → fora",
    grade: [5, 10, 15, 14, 10, 5],
    esperado: {
      proporcao: [1, 1, 2, 2, 1, 1],
      foraDoPadrao: true,
      opcoes: [
        [1, 1, 2, 2, 1, 1],
        [1, 1, 4, 4, 1, 1],
      ],
      metodo: "fora",
    },
  },
];

// ─── (b) distribuição Ave Rara ───────────────────────────────────────────────────────────────────────────────────────────

export const ID = {
  ECOM: "e0000000-0000-4000-8000-000000000001",
  MOEMA: "e0000000-0000-4000-8000-000000000002",
  DIAMOND: "e0000000-0000-4000-8000-000000000003",
  MORUMBI: "e0000000-0000-4000-8000-000000000004",
  ATACADO: "e0000000-0000-4000-8000-000000000005",
} as const;
export type ChaveLoja = keyof typeof ID;

export const LOJAS_AVE_RARA: PlanoLoja[] = [
  { loja_id: ID.ECOM, nome: "E-commerce", ativo: true, is_default: true, ordem: 1 },
  { loja_id: ID.MOEMA, nome: "Moema", ativo: true, is_default: false, ordem: 2 },
  { loja_id: ID.DIAMOND, nome: "Diamond", ativo: true, is_default: false, ordem: 3 },
  { loja_id: ID.MORUMBI, nome: "Morumbi", ativo: true, is_default: false, ordem: 4 },
  { loja_id: ID.ATACADO, nome: "Atacado", ativo: true, is_default: false, ordem: 5 },
];

/** O seed da Ave Rara (spec §3.8): E-commerce (mín 8 + sobra) → Moema (grade cheia ×2) → Diamond+Morumbi (1/tam só-se-ambas) → Atacado (encher até 16, PAUSADO). */
export const REGRAS_AVE_RARA = [
  { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
  { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 2 } },
  { tipo: "umportam", lojas: [ID.DIAMOND, ID.MORUMBI], params: { qtd: 1, soSeTodas: true } },
  { tipo: "cresce", lojas: [ID.ATACADO], params: { teto: 16 }, pausada: true },
];
export const REGRAS_AVE_RARA_ATACADO_ATIVO = REGRAS_AVE_RARA.map((r) =>
  r.tipo === "cresce" ? { tipo: r.tipo, lojas: r.lojas, params: r.params } : r,
);

export type CasoAveRara = {
  nome: string;
  regras: unknown[];
  /** variante → grade (ordem TAM6). */
  grade: Record<number, number[]>;
  /** variante → loja → quantidade por tamanho (ordem TAM6). */
  esperado: Record<number, Record<ChaveLoja, number[]>>;
};

const Z = [0, 0, 0, 0, 0, 0];
export const CASOS_AVE_RARA: CasoAveRara[] = [
  {
    nome: "E-commerce guarda 8 · Moema 2 grades · Diamond+Morumbi 1/tam · Atacado pausado · sobra volta ao E-commerce",
    regras: REGRAS_AVE_RARA,
    grade: { 1: [9, 10, 21, 22, 9, 10] },
    esperado: {
      1: {
        ECOM: [5, 6, 15, 16, 5, 6],
        MOEMA: [2, 2, 4, 4, 2, 2],
        DIAMOND: [1, 1, 1, 1, 1, 1],
        MORUMBI: [1, 1, 1, 1, 1, 1],
        ATACADO: Z,
      },
    },
  },
  {
    nome: "Atacado ATIVO: só GRADES INTEIRAS da sobra, até o teto 16 (2 grades), nunca grade quebrada",
    regras: REGRAS_AVE_RARA_ATACADO_ATIVO,
    grade: { 1: [9, 10, 21, 22, 9, 10] },
    esperado: {
      1: {
        ECOM: [3, 4, 11, 12, 3, 4],
        MOEMA: [2, 2, 4, 4, 2, 2],
        DIAMOND: [1, 1, 1, 1, 1, 1],
        MORUMBI: [1, 1, 1, 1, 1, 1],
        ATACADO: [2, 2, 4, 4, 2, 2],
      },
    },
  },
  {
    nome: "Moema tudo-ou-nada: depois do mínimo sobra 1 grade só → Moema NÃO recebe grade quebrada; Diamond+Morumbi também não (só-se-ambas)",
    regras: REGRAS_AVE_RARA,
    grade: { 1: [2, 2, 4, 4, 2, 2] },
    esperado: { 1: { ECOM: [2, 2, 4, 4, 2, 2], MOEMA: Z, DIAMOND: Z, MORUMBI: Z, ATACADO: Z } },
  },
  {
    nome: "Diamond+Morumbi só-se-ambas: sobra 1 por tamanho (só dá para uma) → nenhuma recebe",
    regras: REGRAS_AVE_RARA,
    grade: { 1: [4, 4, 7, 7, 4, 4] },
    esperado: {
      1: {
        ECOM: [2, 2, 3, 3, 2, 2],
        MOEMA: [2, 2, 4, 4, 2, 2],
        DIAMOND: Z,
        MORUMBI: Z,
        ATACADO: Z,
      },
    },
  },
  {
    nome: "Diamond+Morumbi com soSeTodas desligado: a 1ª serve e a 2ª fica sem",
    regras: [
      REGRAS_AVE_RARA[0],
      REGRAS_AVE_RARA[1],
      { tipo: "umportam", lojas: [ID.DIAMOND, ID.MORUMBI], params: { qtd: 1, soSeTodas: false } },
    ],
    grade: { 1: [4, 4, 7, 7, 4, 4] },
    esperado: {
      1: {
        ECOM: [1, 1, 2, 2, 1, 1],
        MOEMA: [2, 2, 4, 4, 2, 2],
        DIAMOND: [1, 1, 1, 1, 1, 1],
        MORUMBI: Z,
        ATACADO: Z,
      },
    },
  },
  {
    nome: "duas cores: a leitura e a distribuição são POR COR; cor com 3 tamanhos = grade 1-1-1 (Moema 2/tam)",
    regras: REGRAS_AVE_RARA,
    grade: { 1: [9, 10, 21, 22, 9, 10], 2: [0, 0, 5, 5, 5, 0] },
    esperado: {
      1: {
        ECOM: [5, 6, 15, 16, 5, 6],
        MOEMA: [2, 2, 4, 4, 2, 2],
        DIAMOND: [1, 1, 1, 1, 1, 1],
        MORUMBI: [1, 1, 1, 1, 1, 1],
        ATACADO: Z,
      },
      2: {
        ECOM: [0, 0, 3, 3, 3, 0],
        MOEMA: [0, 0, 2, 2, 2, 0],
        DIAMOND: Z,
        MORUMBI: Z,
        ATACADO: Z,
      },
    },
  },
  {
    nome: "grade menor que o mínimo: o E-commerce leva tudo",
    regras: REGRAS_AVE_RARA,
    grade: { 1: [1, 1, 2, 1, 0, 0] },
    esperado: { 1: { ECOM: [1, 1, 2, 1, 0, 0], MOEMA: Z, DIAMOND: Z, MORUMBI: Z, ATACADO: Z } },
  },
];

// ─── (c) acessório (grade "UN") ──────────────────────────────────────────────────────────────────────────────────────────

/** Regras de TAMANHO (têm de ser ignoradas no acessório) misturadas com as de quantidade total. */
export const REGRAS_ACESSORIO = [
  { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
  { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 50 } },
  { tipo: "umportam", lojas: [ID.DIAMOND, ID.MORUMBI], params: { qtd: 1 } },
  { tipo: "maxtam", lojas: [ID.MOEMA], params: { teto: 3 } },
  { tipo: "substtam", lojas: [ID.MOEMA], params: { trocas: [[0, 1]] } },
  { tipo: "central", lojas: [ID.ECOM], params: {} },
  { tipo: "arredonda", lojas: [ID.MOEMA], params: { multiplo: 4, modo: "baixo" } },
];

// ─── (d) um exemplar válido de CADA UM dos 17 tipos (contrato SQL ⇄ TS) ─────────────────────────────────────────────────

export const REGRAS_CATALOGO: Array<Record<string, unknown>> = [
  { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
  { tipo: "proporcao", lojas: [ID.MOEMA], params: { qtd: 2 } },
  { tipo: "umportam", lojas: [ID.DIAMOND, ID.MORUMBI], params: { qtd: 1, soSeTodas: true } },
  { tipo: "cresce", lojas: [ID.ATACADO], params: { teto: 16 } },
  { tipo: "percent", lojas: [ID.MOEMA], params: { percent: 25 } },
  { tipo: "espelhar", lojas: [ID.DIAMOND], params: { ref: ID.MOEMA } },
  { tipo: "grademin", lojas: [ID.MORUMBI], params: { qtd: 1 } },
  {
    tipo: "percent_lojas",
    lojas: [ID.ECOM, ID.MOEMA],
    params: {
      modo: "simples",
      pesos: [
        { loja: ID.ECOM, percent: 60 },
        { loja: ID.MOEMA, percent: 40 },
      ],
    },
  },
  { tipo: "maxtotal", lojas: [ID.MOEMA], params: { teto: 24 } },
  { tipo: "maxtam", lojas: [ID.MOEMA], params: { teto: 4 } },
  { tipo: "maxmais", lojas: [ID.ATACADO], params: { ref: ID.MOEMA, margem: 2 } },
  { tipo: "minenviar", lojas: [ID.ATACADO], params: { min: 8 } },
  {
    tipo: "condicao",
    lojas: [ID.MOEMA],
    params: {
      condicoes: [
        { campo: "total", op: ">=", valor: 50 },
        { campo: "num_cores", op: "entre", valor: 2, valor2: 6, conect: "E" },
        { campo: "categoria", op: "=", valor: "Vestidos", conect: "OU" },
        { campo: "peca_tamanho", op: ">", valor: 10, tamanho: 3 },
        { campo: "faixa_preco", op: "<=", valor: 99999, margem: 5 },
      ],
    },
  },
  {
    tipo: "substtam",
    lojas: [ID.MOEMA],
    params: {
      trocas: [
        [3, 2],
        [2, 4],
      ],
    },
  },
  { tipo: "arredonda", lojas: [ID.MOEMA], params: { multiplo: 2, modo: "baixo" } },
  { tipo: "central", lojas: [ID.ECOM], params: {} },
  {
    tipo: "blocos",
    lojas: [ID.MOEMA],
    quantidade: { tipo: "proporcao", qtd: 2 },
    limites: [
      { tipo: "maxtotal", teto: 20 },
      { tipo: "maxtam", teto: 4 },
    ],
    condicoes: [
      { campo: "total", op: ">", valor: 30 },
      { campo: "linha", op: "=", valor: "Casual", conect: "OU" },
    ],
  },
];

// ─── (e) repartir por % entre várias lojas (`percent_lojas`, Task 7 — decisão do dono 08/dez) ──────────────────────────────

const simplesPesos = (...p: Array<[string, number]>) => ({
  modo: "simples",
  pesos: p.map(([loja, percent]) => ({ loja, percent })),
});
const detalhadoPesos = (...p: Array<[string, Record<string, number>]>) => ({
  modo: "detalhado",
  pesos: p.map(([loja, porTamanho]) => ({ loja, porTamanho })),
});

export type CasoPercentLojas = {
  nome: string;
  regras: unknown[];
  /** grade real (ordem TAM6). */
  grade: number[];
  /** loja → quantidade por tamanho (ordem TAM6). Lojas omitidas = zeros. */
  esperado: Partial<Record<ChaveLoja, number[]>>;
};

export const CASOS_PERCENT_LOJAS: CasoPercentLojas[] = [
  {
    nome: "DONO: 50/50 repartido TAMANHO A TAMANHO — 15 M → 8 e 7 (extra p/ a 1ª loja), 10 P → 5 e 5",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.ECOM, ID.MOEMA],
        params: simplesPesos([ID.ECOM, 50], [ID.MOEMA, 50]),
      },
    ],
    grade: [10, 10, 10, 15, 20, 13],
    esperado: { ECOM: [5, 5, 5, 8, 10, 7], MOEMA: [5, 5, 5, 7, 10, 6] },
  },
  {
    nome: "40/30/30: empate 0,5/0,5 (15 → 6, 4,5, 4,5) vai para a loja de maior prioridade entre as empatadas; maior resto vence o desempate",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.ECOM, ID.MOEMA, ID.DIAMOND],
        params: simplesPesos([ID.ECOM, 40], [ID.MOEMA, 30], [ID.DIAMOND, 30]),
      },
    ],
    grade: [10, 15, 7, 1, 0, 3],
    esperado: {
      ECOM: [4, 6, 3, 1, 0, 1],
      MOEMA: [3, 5, 2, 0, 0, 1],
      DIAMOND: [3, 4, 2, 0, 0, 1],
    },
  },
  {
    nome: "detalhado (matriz loja×tamanho): Moema 60% do M e 40% do P; Diamond o inverso; tamanho FORA da matriz (PP, G) não é repartido → sobra p/ a loja default",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.MOEMA, ID.DIAMOND],
        params: detalhadoPesos([ID.MOEMA, { P: 40, M: 60 }], [ID.DIAMOND, { P: 60, M: 40 }]),
      },
    ],
    grade: [5, 0, 10, 15, 8, 0],
    esperado: { ECOM: [5, 0, 0, 0, 8, 0], MOEMA: [0, 0, 4, 9, 0, 0], DIAMOND: [0, 0, 6, 6, 0, 0] },
  },
  {
    nome: "detalhado: chave de tamanho com espaço/caixa diferente do tamanho da grade ('m ' ≡ 'M')",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.ECOM, ID.MOEMA],
        params: detalhadoPesos([ID.ECOM, { "m ": 70 }], [ID.MOEMA, { " M": 30 }]),
      },
    ],
    grade: [0, 0, 0, 10, 0, 0],
    esperado: { ECOM: [0, 0, 0, 7, 0, 0], MOEMA: [0, 0, 0, 3, 0, 0] },
  },
  {
    nome: "pesos que NÃO somam 100 são RELATIVOS: 50/30 de 8 = 62,5/37,5 → 5 e 3",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.MOEMA, ID.DIAMOND],
        params: simplesPesos([ID.MOEMA, 50], [ID.DIAMOND, 30]),
      },
    ],
    grade: [0, 0, 8, 0, 0, 0],
    esperado: { MOEMA: [0, 0, 5, 0, 0, 0], DIAMOND: [0, 0, 3, 0, 0, 0] },
  },
  {
    nome: "percentual com decimal (33,3 / 33,3 / 33,4) de 10 → 3, 3, 4 (maior resto: a de 33,4 vence)",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.ECOM, ID.MOEMA, ID.DIAMOND],
        params: simplesPesos([ID.ECOM, 33.3], [ID.MOEMA, 33.3], [ID.DIAMOND, 33.4]),
      },
    ],
    grade: [0, 0, 10, 0, 0, 0],
    esperado: { ECOM: [0, 0, 3, 0, 0, 0], MOEMA: [0, 0, 3, 0, 0, 0], DIAMOND: [0, 0, 4, 0, 0, 0] },
  },
  {
    nome: "peso 0% para uma loja: ela não recebe nada; o resto reparte (100/0)",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.MOEMA, ID.DIAMOND],
        params: simplesPesos([ID.MOEMA, 0], [ID.DIAMOND, 100]),
      },
    ],
    grade: [3, 3, 3, 3, 3, 3],
    esperado: { DIAMOND: [3, 3, 3, 3, 3, 3] },
  },
  {
    nome: "todos os pesos 0: nada é repartido (NÃO divide por igual) — a grade inteira vai para a loja default",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.MOEMA, ID.DIAMOND],
        params: simplesPesos([ID.MOEMA, 0], [ID.DIAMOND, 0]),
      },
    ],
    grade: [3, 3, 3, 3, 3, 3],
    esperado: { ECOM: [3, 3, 3, 3, 3, 3] },
  },
  {
    nome: "Σ=real com regra ANTERIOR: Ecom guarda 8, o que sobra é repartido 50/50 Moema/Diamond (extra p/ Moema)",
    regras: [
      { tipo: "minimo", lojas: [ID.ECOM], params: { min: 8 } },
      {
        tipo: "percent_lojas",
        lojas: [ID.MOEMA, ID.DIAMOND],
        params: simplesPesos([ID.MOEMA, 50], [ID.DIAMOND, 50]),
      },
    ],
    grade: [9, 10, 21, 22, 9, 10],
    esperado: {
      ECOM: [1, 1, 2, 2, 1, 1],
      MOEMA: [4, 5, 10, 10, 4, 5],
      DIAMOND: [4, 4, 9, 10, 4, 4],
    },
  },
];

/** Acessório (grade UN): o % se aplica ao único "tamanho" UN (quantidade total). */
export const CASOS_PERCENT_LOJAS_UN: Array<{
  nome: string;
  regras: unknown[];
  total: number;
  esperado: Partial<Record<ChaveLoja, number>>;
}> = [
  {
    nome: "UN simples 50/50 de 15 → 8 e 7",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.ECOM, ID.MOEMA],
        params: simplesPesos([ID.ECOM, 50], [ID.MOEMA, 50]),
      },
    ],
    total: 15,
    esperado: { ECOM: 8, MOEMA: 7 },
  },
  {
    nome: "UN detalhado (chave UN) 70/30 de 10 → 7 e 3",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.ECOM, ID.MOEMA],
        params: detalhadoPesos([ID.ECOM, { UN: 70 }], [ID.MOEMA, { UN: 30 }]),
      },
    ],
    total: 10,
    esperado: { ECOM: 7, MOEMA: 3 },
  },
  {
    nome: "UN com 40/30/30 de 10 → 4, 3, 3",
    regras: [
      {
        tipo: "percent_lojas",
        lojas: [ID.ECOM, ID.MOEMA, ID.DIAMOND],
        params: simplesPesos([ID.ECOM, 40], [ID.MOEMA, 30], [ID.DIAMOND, 30]),
      },
    ],
    total: 10,
    esperado: { ECOM: 4, MOEMA: 3, DIAMOND: 3 },
  },
];
