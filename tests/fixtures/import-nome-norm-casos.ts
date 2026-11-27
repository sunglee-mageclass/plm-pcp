// Fixture ANTI-DRIFT da normalização de nome da Importação: o MESMO caso roda no espelho TS (`normNomeImport`,
// tests/unit/import-nome-norm.test.ts) e no SQL `public._import_nome_norm` (tests/integration/
// import-nome-norm-antidrift.test.ts). `esperado` = o que o SQL devolve (verificado na cópia local); o teste de
// integração confere SQL = esperado = TS. Mexeu na regra → mexe no SQL, no TS e aqui.
// Caracteres invisíveis entram por CODE POINT (`u(0xa0)`), nunca literais, para o arquivo ser auditável.

export type CasoNomeNorm = { nome: string; entrada: string; esperado: string };

const u = (...cps: number[]) => String.fromCodePoint(...cps);
const NBSP = u(0xa0);
const TAB = u(0x09);
const ZWSP = u(0x200b);
const BOM = u(0xfeff);
const ACENTO_COMB = u(0x0301);

export const CASOS_NOME_NORM: CasoNomeNorm[] = [
  { nome: "vazio", entrada: "", esperado: "" },
  { nome: "só espaços", entrada: "    ", esperado: "" },
  { nome: "ASCII simples", entrada: "Vestido Suelen", esperado: "vestido suelen" },
  { nome: "maiúsculas", entrada: "MALHA CANELADA", esperado: "malha canelada" },
  { nome: "acentos a minúsculos", entrada: "áàâãä", esperado: "aaaaa" },
  { nome: "acentos A maiúsculos", entrada: "ÁÀÂÃÄ", esperado: "aaaaa" },
  { nome: "acentos e", entrada: "éèêë ÉÈÊË", esperado: "eeee eeee" },
  { nome: "acentos i", entrada: "íìîï ÍÌÎÏ", esperado: "iiii iiii" },
  { nome: "acentos o", entrada: "óòôõö ÓÒÔÕÖ", esperado: "ooooo ooooo" },
  { nome: "acentos u", entrada: "úùûü ÚÙÛÜ", esperado: "uuuu uuuu" },
  { nome: "cedilha", entrada: "Ação Maçã", esperado: "acao maca" },
  { nome: "cedilha maiúscula", entrada: "ÇARAMELO", esperado: "caramelo" },
  { nome: "ñ da lista", entrada: "Piñata Ñandú", esperado: "pinata nandu" },
  { nome: "espaços internos múltiplos", entrada: "Vestido    Suelen   Longo", esperado: "vestido suelen longo" },
  { nome: "espaços nas pontas", entrada: "   Saia Mary   ", esperado: "saia mary" },
  { nome: "tab interno", entrada: `Saia${TAB}Mary`, esperado: "saia mary" },
  { nome: "tab nas pontas", entrada: `${TAB}Saia Mary${TAB}`, esperado: "saia mary" },
  { nome: "quebra de linha", entrada: "Saia\nMary\r\nLonga", esperado: "saia mary longa" },
  { nome: "NBSP interno", entrada: `Saia${NBSP}Mary`, esperado: "saia mary" },
  { nome: "NBSP nas pontas", entrada: `${NBSP}Saia Mary${NBSP}`, esperado: "saia mary" },
  { nome: "em-space e espaço fino", entrada: `Saia${u(0x2003)}Mary${u(0x2009)}Longa`, esperado: "saia mary longa" },
  { nome: "espaço ideográfico", entrada: `Saia${u(0x3000)}Mary`, esperado: "saia mary" },
  { nome: "NEL (U+0085)", entrada: `Saia${u(0x85)}Mary`, esperado: "saia mary" },
  { nome: "separador de arquivo (U+001C)", entrada: `Saia${u(0x1c)}Mary`, esperado: "saia mary" },
  { nome: "VT e FF", entrada: `Saia${u(0x0b)}Mary${u(0x0c)}Longa`, esperado: "saia mary longa" },
  { nome: "ZWSP NÃO é espaço", entrada: `Saia${ZWSP}Mary`, esperado: `saia${ZWSP}mary` },
  { nome: "BOM/FEFF NÃO é espaço no PG", entrada: `Saia${BOM}Mary`, esperado: `saia${BOM}mary` },
  { nome: "ü minúsculo (está na lista)", entrada: "Pingüim", esperado: "pinguim" },
  { nome: "ÿ fora da lista", entrada: "Ÿ ÿ", esperado: "ÿ ÿ" },
  { nome: "å fora da lista (ö está)", entrada: "Ångström Å", esperado: "ångstrom å" },
  { nome: "ß e œ fora da lista", entrada: "Straße Œuvre", esperado: "straße œuvre" },
  { nome: "a + acento combinante fica", entrada: `a${ACENTO_COMB}`, esperado: `a${ACENTO_COMB}` },
  { nome: "números preservados", entrada: "Malha 30/1 Nº 2", esperado: "malha 30/1 nº 2" },
  { nome: "pontuação preservada", entrada: "Botão (Ø 15mm) - Preto", esperado: "botao (ø 15mm) - preto" },
  { nome: "İ maiúsculo (lower completo)", entrada: "İstanbul", esperado: `i${u(0x307)}stanbul` },
  { nome: "sigma final (PG e JS aplicam ς)", entrada: "ΑΣ", esperado: "ας" },
  { nome: "sigma no meio e sozinho", entrada: "ΑΣΑ Σ", esperado: "ασα σ" },
  { nome: "emoji", entrada: "Saia 🙂 Mary", esperado: "saia 🙂 mary" },
];
