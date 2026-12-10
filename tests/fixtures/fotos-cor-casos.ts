// Casos do casamento nome-de-arquivo → SKU até a cor (Importar fotos por cor, regra B').
// A fonte da regra é o plano docs/superpowers/plans/2026-12-09-importar-fotos-por-cor.md
// (seção "Regra do casamento — casos (A × B × B')"). Cada caso traz a expectativa de B'.
//   - `esperado` é "casou:<skuCor>", "sem_sku", "ambiguo", "sku_repetido" ou "reprovado".
//   - `semI1: true` monta o índice SEM o item I1 (o SKU certo ausente do catálogo, caso 13).
// Nomes reais que o dono mandar (decisão 6) entram como casos 26+, com a expectativa conferida por ele.
// Os nomes dos casos 22 e 23 estão escritos com escape Unicode (O com agudo composto e "o" + acento
// combinante), nunca com o caractere cru: um editor ou ferramenta que normalize para NFC transformaria o
// caso 23 (NFD) em um caso comum, e ele deixaria de provar a remoção do acento combinante. O teste
// confere que esses dois códigos continuam nos nomes (tests/unit/fotos-cor-casar.test.ts).
import type { ItemCatalogo } from "../../src/lib/import/fotos-cor/tipos";

type ItemBase = Pick<ItemCatalogo, "modeloId" | "familiaId" | "versao" | "nome" | "ref" | "origem">;

// Mesmo produto (VESTIDO SUELEN) para as cores I1, I2 e I3.
const SUELEN: ItemBase = {
  modeloId: "modelo-suelen",
  familiaId: "familia-suelen",
  versao: 1,
  nome: "VESTIDO SUELEN",
  ref: "OPVL1497",
  origem: "interno",
};

/** AZUL / INDIGO (SKU até a cor + apelido). */
export const I1: ItemCatalogo = {
  ...SUELEN,
  skuCor: "OPVL1497AZ042",
  corId: "cor-azul",
  corApelidoId: "apelido-indigo",
  corNome: "AZUL",
  apelidoNome: "INDIGO",
  reprovado: false,
};

/** AZUL sem apelido (mesmo produto de I1: o SKU de I2 é prefixo do SKU de I1). */
export const I2: ItemCatalogo = {
  ...SUELEN,
  skuCor: "OPVL1497AZ",
  corId: "cor-azul",
  corApelidoId: null,
  corNome: "AZUL",
  apelidoNome: null,
  reprovado: false,
};

/** PRETO / 213. */
export const I3: ItemCatalogo = {
  ...SUELEN,
  skuCor: "OPVL1497PT213",
  corId: "cor-preto",
  corApelidoId: "apelido-213",
  corNome: "PRETO",
  apelidoNome: "213",
  reprovado: false,
};

/** CLUTCH ELARA: 2 modelos de famílias diferentes com o MESMO SKU (SKU repetido). */
export const I4A: ItemCatalogo = {
  skuCor: "ACBO0171BG118",
  modeloId: "modelo-elara-a",
  familiaId: "familia-elara-a",
  versao: 1,
  nome: "CLUTCH ELARA",
  ref: "ACBO0171",
  origem: "revenda",
  corId: "cor-bege",
  corApelidoId: "apelido-118",
  corNome: "BEGE",
  apelidoNome: "118",
  reprovado: false,
};

export const I4B: ItemCatalogo = {
  ...I4A,
  modeloId: "modelo-elara-b",
  familiaId: "familia-elara-b",
};

/** Outro produto: o SKU atual é `OPVM0595…`, não o `OPVM0582…` de uma etiqueta antiga (caso 17). */
export const I5: ItemCatalogo = {
  skuCor: "OPVM0595VM099",
  modeloId: "modelo-macacao",
  familiaId: "familia-macacao",
  versao: 1,
  nome: "MACACAO LUCA",
  ref: "OPVM0595",
  origem: "interno",
  corId: "cor-vermelho",
  corApelidoId: "apelido-099",
  corNome: "VERMELHO",
  apelidoNome: "099",
  reprovado: false,
};

/** Produto reprovado: não recebe foto (decisão 4). */
export const I6: ItemCatalogo = {
  skuCor: "OPVC1614OW001",
  modeloId: "modelo-camisa",
  familiaId: "familia-camisa",
  versao: 1,
  nome: "CAMISA NINA",
  ref: "OPVC1614",
  origem: "interno",
  corId: "cor-offwhite",
  corApelidoId: "apelido-001",
  corNome: "OFF WHITE",
  apelidoNome: "001",
  reprovado: true,
};

export const CATALOGO: ItemCatalogo[] = [I1, I2, I3, I4A, I4B, I5, I6];
export const CATALOGO_SEM_I1: ItemCatalogo[] = CATALOGO.filter((i) => i !== I1);

/** `tamanhos_sku` da Ave Rara: chaves da grade → sigla usada no SKU (PPP vira 3P). */
export const TAMANHOS_AVE: Record<string, string> = {
  G: "G",
  M: "M",
  P: "P",
  "34": "34",
  "36": "36",
  "38": "38",
  "40": "40",
  "42": "42",
  "44": "44",
  GG: "GG",
  PP: "PP",
  PPP: "3P",
};

export type CasoCasamento = {
  n: number;
  nome: string;
  esperado: string;
  semI1?: true;
  porque: string;
};

export const CASOS: CasoCasamento[] = [
  {
    n: 1,
    nome: "OPVL1497PT213.jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "SKU exato, sem cauda",
  },
  {
    n: 2,
    nome: "OPVL1497PT213P.jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "tamanho colado (P)",
  },
  {
    n: 3,
    nome: "OPVL1497PT213-P.jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "tamanho depois de separador",
  },
  {
    n: 4,
    nome: "OPVL1497PT213_M.JPG",
    esperado: "casou:OPVL1497PT213",
    porque: "sublinhado e extensão em maiúscula",
  },
  {
    n: 5,
    nome: "OPVL1497PT21340.jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "tamanho numérico colado (40)",
  },
  {
    n: 6,
    nome: "OPVL1497PT2133P.jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "sigla do tamanho colada (3P, valor de PPP)",
  },
  {
    n: 7,
    nome: "OPVL1497PT213PPP.jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "nome do tamanho colado (PPP, chave)",
  },
  {
    n: 8,
    nome: "OPVL1497PT213 (1).jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "cópia do sistema operacional: espaço e (1)",
  },
  {
    n: 9,
    nome: "OPVL1497PT213 copia.png",
    esperado: "casou:OPVL1497PT213",
    porque: "cauda depois de espaço, extensão png",
  },
  {
    n: 10,
    nome: "opvl1497pt213-final.webp",
    esperado: "casou:OPVL1497PT213",
    porque: "minúsculas, cauda depois de hífen, extensão webp",
  },
  {
    n: 11,
    nome: "OPVL1497AZ042M.jpg",
    esperado: "casou:OPVL1497AZ042",
    porque: "REF+COR+APEL vence REF+COR (042M não é fronteira válida)",
  },
  {
    n: 12,
    nome: "OPVL1497AZM.jpg",
    esperado: "casou:OPVL1497AZ",
    porque: "REF+COR com tamanho colado",
  },
  {
    n: 13,
    nome: "OPVL1497AZ042M.jpg",
    esperado: "sem_sku",
    semI1: true,
    porque: "SKU certo ausente do catálogo: nunca cai no produto vizinho",
  },
  {
    n: 14,
    nome: "OPVL1497PT213P2.jpg",
    esperado: "sem_sku",
    porque: "cauda que não é tamanho (P2): custo conhecido de B'",
  },
  {
    n: 15,
    nome: "OPVL1497PT213final.jpg",
    esperado: "sem_sku",
    porque: "cauda colada que não é tamanho: custo conhecido de B'",
  },
  { n: 16, nome: "ACBO0171BG118.jpg", esperado: "sku_repetido", porque: "mesmo SKU em 2 produtos" },
  {
    n: 17,
    nome: "OPVM0582VM112P.jpg",
    esperado: "sem_sku",
    porque: "SKU de etiqueta defasado nunca casa com outro produto",
  },
  { n: 18, nome: "OPVC1614OW001.jpg", esperado: "reprovado", porque: "produto reprovado" },
  { n: 19, nome: "IMG_4521.jpg", esperado: "sem_sku", porque: "nome de câmera, sem SKU" },
  { n: 20, nome: "OPVL1497PT213", esperado: "casou:OPVL1497PT213", porque: "sem extensão" },
  {
    n: 21,
    nome: "OPVL1497AZ.M.jpg",
    esperado: "casou:OPVL1497AZ",
    porque: "ponto antes do tamanho: .M não é extensão de imagem",
  },
  {
    n: 22,
    nome: "\u00D3PVL1497PT213.jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "acento composto (O com agudo, NFC) sai na normalização",
  },
  {
    n: 23,
    nome: "OPVL1497PT213 co\u0301pia.jpg",
    esperado: "casou:OPVL1497PT213",
    porque: "acento combinante (NFD, como o macOS entrega) sai na normalização",
  },
  { n: 24, nome: ".jpg", esperado: "sem_sku", porque: "só a extensão: nome vazio" },
  {
    n: 25,
    nome: "OPVL1497AZ042.jpg",
    esperado: "casou:OPVL1497AZ042",
    porque: "REF+COR+APEL exato, sem ambiguidade com REF+COR",
  },
];
