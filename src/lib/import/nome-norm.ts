// Normalização de NOME para a Importação em massa — espelho EXATO do SQL `public._import_nome_norm`
// (supabase/migrations/20260921160000_importar_tecido_upsert.sql):
//
//   lower(btrim(regexp_replace(translate(coalesce(_s,''), <acentos>, <sem acento>), '\s+', ' ', 'g')))
//
// Passos (mesma ordem do SQL):
//  1. troca SÓ os caracteres da lista fixa do `translate` (acentos PT-BR + ç + ñ). Qualquer outro
//     (ä/ö/ü maiúsculos fora da lista, å, é decomposto com U+0301…) fica como está — NÃO usa NFD genérico;
//  2. junta qualquer sequência de espaço em branco num único espaço (`\s+`);
//  3. btrim = só ESPAÇO ASCII (como após o passo 2 só sobram espaços simples, equivale a aparar as pontas);
//  4. minúsculas.
//
// ⚠️ DIVERGÊNCIAS TS × SQL medidas (varredura de todo o BMP + plano 1 contra a cópia local, PG17 en_US.UTF-8):
//  - `\s` do Postgres ≠ `\s` do JavaScript. PG (iswspace): U+0009–000D, U+001C–001F, U+0020, U+0085, U+00A0,
//    U+1680, U+2000–200A, U+2028, U+2029, U+202F, U+205F, U+3000. JS `\s` não tem U+001C–001F nem U+0085 e TEM
//    U+FEFF (que o PG não trata como espaço). Por isso aqui a classe é EXPLÍCITA (não `\s`).
//  - `lower` do Postgres × `toLowerCase` do JS: iguais para tudo que importa (inclui İ → i̇, ß, Σ). Só diferem
//    em letras de versões novas do Unicode que o JS conhece e o PG da cópia não (ex.: U+1C89, U+A7CB…, U+10D50…,
//    U+16EA0…) — fora de qualquer nome real de tecido/aviamento/produto; aceito.
//  - A "referência" de ws/lower depende do locale do banco (libc). A fixture anti-drift
//    (`tests/fixtures/import-nome-norm-casos.ts` + `tests/integration/import-nome-norm-antidrift.test.ts`) roda
//    cada caso no SQL da cópia local e falha se o espelho divergir. O SQL é a referência.

const ACENTOS_DE = "áàâãäÁÀÂÃÄéèêëÉÈÊËíìîïÍÌÎÏóòôõöÓÒÔÕÖúùûüÚÙÛÜçÇñÑ";
const ACENTOS_PARA = "aaaaaAAAAAeeeeEEEEiiiiIIIIoooooOOOOOuuuuUUUUcCnN";

// translate(): caractere a caractere, pelo code point (a lista é toda BMP, mas itera por code point por segurança).
const MAPA_ACENTOS: ReadonlyMap<string, string> = new Map(
  Array.from(ACENTOS_DE).map((ch, i) => [ch, ACENTOS_PARA[i]] as [string, string]),
);

// `\s` do Postgres (ver cabeçalho): classe EXPLÍCITA por code point (não o `\s` do JS).
const FAIXAS_ESPACO_PG: ReadonlyArray<readonly [number, number]> = [
  [0x09, 0x0d],
  [0x1c, 0x1f],
  [0x20, 0x20],
  [0x85, 0x85],
  [0xa0, 0xa0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x2028, 0x2029],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
];
const ESPACOS_PG = new RegExp(
  "[" +
    FAIXAS_ESPACO_PG.map(([a, b]) => `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}`).join("") +
    "]+",
  "gu",
);

export function normNomeImport(s: string | null | undefined): string {
  const semAcento = Array.from(s ?? "")
    .map((ch) => MAPA_ACENTOS.get(ch) ?? ch)
    .join("");
  const aparado = semAcento.replace(ESPACOS_PG, " ").replace(/^ +| +$/g, ""); // btrim: só espaço ASCII
  // lower da string inteira: o PG (libc/ICU da cópia) aplica o mesmo mapeamento completo do JS, inclusive
  // sigma final (ΑΣ → ας) e İ → i̇ — conferido na fixture.
  return aparado.toLowerCase();
}
