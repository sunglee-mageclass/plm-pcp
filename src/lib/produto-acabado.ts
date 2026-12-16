// Helpers puros do módulo Produto Acabado / Revenda.
//
// Espelham lógica que TAMBÉM existe no banco (migrations 20260807140000/150000/170000)
// — mantidos aqui pra o front poder mostrar PREVIEWS (ex.: sigla de REF/nº de OC antes
// de salvar) sem round-trip ao servidor. Regras espelhadas de:
//   - `_norm3(text)` / `_grupo_eh_acessorio(uuid)` (normalização de sigla)
//   - `_split_maior_resto(int, jsonb)` (método do maior resto / Hamilton)
//   - `fn_produto_acabado_ref()` / `fn_oc_p_acabado_numero()` (siglas de REF/nº OC)
//   - `salvar_oc_p_acabado` (cadeia de valores bruto → desconto → unitário real)
// O NÚMERO sequencial (contador por tenant) sempre vem do banco — as funções de
// preview aqui devolvem só a SIGLA.

const DIACRITICOS = /[\u0300-\u036f]/g;

// Mapa EXATO da tabela `translate()` usada pelo SQL em `_norm3`/`_grupo_eh_acessorio`
// (`ÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúç` → `AAAAEEIOOOUCaaaaeeiooouc`) — só essa lista fixa de
// acentos PT-BR é convertida. Achado de review (FIX ROUND 1, Task 4): um
// `.normalize("NFD")` genérico convertia TAMBÉM acentos fora dessa lista (ex.:
// ä/ö/ü/ñ/ï), que o banco NÃO reconhece — esses caracteres continuam não-A-Za-z e são
// DESCARTADOS pelo passo seguinte, não convertidos pra letra-base. Repro confirmado ao
// vivo: `_norm3('Ärger')`='RGE' (Ä descartado) vs NFD dava 'ARG' (Ä→A, errado);
// `_norm3('Ñandú')`='AND' (Ñ descartado) vs NFD dava 'NAN' (Ñ→N, errado).
const TRANSLATE_ACENTOS_PT: Record<string, string> = {
  Á: "A", À: "A", Â: "A", Ã: "A",
  É: "E", Ê: "E",
  Í: "I",
  Ó: "O", Ô: "O", Õ: "O",
  Ú: "U",
  Ç: "C",
  á: "a", à: "a", â: "a", ã: "a",
  é: "e", ê: "e",
  í: "i",
  ó: "o", ô: "o", õ: "o",
  ú: "u",
  ç: "c",
};

/** Normaliza: aplica a MESMA tabela de `translate()` do SQL (só a lista fixa de acentos
 *  PT-BR acima — acento fora dela NÃO converte, e cai fora no filtro seguinte), mantém
 *  só letras A-Z, maiúsculo, 3 primeiras — espelha `_norm3(text)` byte-a-byte (translate
 *  + regexp_replace + substr + upper). */
export function norm3(s: string | null | undefined): string {
  const traduzido = Array.from(s ?? "")
    .map((ch) => TRANSLATE_ACENTOS_PT[ch] ?? ch)
    .join("");
  const soLetras = traduzido.replace(/[^A-Za-z]/g, "");
  return soLetras.slice(0, 3).toUpperCase();
}

/** true se o nome do grupo indica "acessório" (grade única, REF/nº-OC no formato de
 *  acessório) — mesma normalização (sem acento, minúsculo) + substring de `_grupo_eh_acessorio`. */
export function ehGrupoAcessorio(nomeGrupo: string | null | undefined): boolean {
  const norm = (nomeGrupo ?? "").normalize("NFD").replace(DIACRITICOS, "").toLowerCase();
  return norm.includes("acessor");
}

/**
 * Número JS (finito, > 0) → o decimal que ele IMPRIME, como inteiro × 10^-escala (BigInt, sem ponto flutuante):
 * 1.5 → { m: 15n, escala: 1 }; 7 → { m: 7n, escala: 0 }. É o que o `numeric` do Postgres lê do jsonb.
 */
function decimalExato(n: number): { m: bigint; escala: number } {
  // `toExponential()` sem argumento imprime só os dígitos que identificam o número: "1.5e+0", "5e-1", "1.234e+21".
  const [mant, exp] = n.toExponential().split("e");
  const [inteira, frac = ""] = mant.split(".");
  const digitos = BigInt(inteira + frac);
  const e10 = Number(exp) - frac.length; // valor = digitos × 10^e10
  return e10 >= 0 ? { m: digitos * BigInt(10) ** BigInt(e10), escala: 0 } : { m: digitos, escala: -e10 };
}

/**
 * Método do maior resto (Hamilton) — espelha `_split_maior_resto(_total int, _pesos jsonb)` do banco, em ARITMÉTICA EXATA.
 *
 * E1 (T7): a conta era em ponto flutuante e errava o desempate de frações IGUAIS em ~1% dos casos (ex.: 1000 em 1-4-7: as três
 * frações valem 1/3 e o `exato - floor` em double não empata). Agora o numerador de cada fração é inteiro — (total × peso) mod Σpesos,
 * todos sobre o MESMO denominador Σpesos, então comparar numeradores é comparar frações — e os pesos decimais (0,5; 1,5) entram numa
 * escala comum de 10^k (BigInt). Mesmo desempate do banco: maior fração primeiro; empate → menor CHAVE (code unit).
 * Limite aceito (registrado em tests/integration/e1-grade-regra.test.ts): o `numeric` do Postgres divide com escala finita; empate de
 * fração de DÍZIMA entre numeradores de lados opostos de Σ (peso fracionário, ou inteiro alto com total pequeno) pode ser decidido por
 * ela antes da chave — nos dados reais (22 formas de proporção × totais 1..400) são 0 divergências.
 *
 * Caso degenerado (Σ dos pesos POSITIVOS = 0 — todos os pesos são 0 ou negativos):
 * TODAS as chaves passam a valer peso 1 (split igualitário por maior resto), o que
 * preserva Σ resultado = total. Caso normal (Σ > 0): pesos originais mantidos —
 * chave com peso ≤ 0 (ou inválido: NaN) entre pesos positivos continua recebendo 0. `total` é arredondado (o SQL recebe integer);
 * não finito = 0.
 */
export function splitMaiorResto(total: number, pesos: Record<string, number>): Record<string, number> {
  const chaves = Object.keys(pesos);
  if (chaves.length === 0) return {};
  const n = BigInt(Number.isFinite(total) ? Math.round(total) : 0);
  const zero = BigInt(0);
  const um = BigInt(1);

  // peso positivo e finito → decimal exato; ≤ 0, NaN e ±Infinity valem 0 (o SQL só olha `peso > 0`)
  const dec = chaves.map((k) => {
    const p = pesos[k];
    return p > 0 && Number.isFinite(p) ? decimalExato(p) : null;
  });
  const temPositivo = dec.some((d) => d !== null);
  const escala = dec.reduce((m, d) => Math.max(m, d?.escala ?? 0), 0);
  const w: bigint[] = dec.map((d) => (temPositivo ? (d ? d.m * BigInt(10) ** BigInt(escala - d.escala) : zero) : um));
  const soma = w.reduce((s, x) => s + x, zero); // > 0: há peso positivo, ou (degenerado) todas as chaves valem 1

  const base: bigint[] = [];
  const resto: bigint[] = []; // numerador da fração (denominador comum = soma)
  let somaBase = zero;
  w.forEach((x, i) => {
    if (x > zero) {
      const num = n * x;
      let q = num / soma;
      let r = num % soma;
      if (r < zero) { q -= um; r += soma; } // piso de verdade também para total negativo (BigInt trunca para zero)
      base[i] = q;
      resto[i] = r;
    } else {
      base[i] = zero;
      resto[i] = zero;
    }
    somaBase += base[i];
  });
  const sobra = n - somaBase;

  const ranqueado = chaves.map((_, i) => i).sort((a, b) => {
    if (resto[a] !== resto[b]) return resto[a] > resto[b] ? -1 : 1; // maior fração primeiro
    return chaves[a] < chaves[b] ? -1 : chaves[a] > chaves[b] ? 1 : 0; // desempate: chave asc
  });

  const resultado: Record<string, number> = {};
  ranqueado.forEach((i, idx) => {
    resultado[chaves[i]] = Number(base[i]) + (BigInt(idx) < sobra ? 1 : 0);
  });
  return resultado;
}

/**
 * Cadeia de valores de compra: bruto → total com desconto → unitário real.
 * Espelha os derivados de `ocs_p_acabado` (`salvar_oc_p_acabado`):
 *   bruto = qtd × valorUnit
 *   totalDesc = bruto × (1 − descontoPct/100)
 *   unitReal = totalDesc / qtd (0 se qtd ≤ 0)
 */
export function cadeiaValores(
  qtd: number,
  valorUnit: number,
  descontoPct: number,
): { bruto: number; totalDesc: number; unitReal: number } {
  const arred = (v: number) => Math.round(v * 100) / 100;
  const bruto = arred(qtd * valorUnit);
  const totalDesc = arred(bruto * (1 - descontoPct / 100));
  const unitReal = qtd > 0 ? arred(totalDesc / qtd) : 0;
  return { bruto, totalDesc, unitReal };
}

/**
 * Preview da SIGLA da REF do produto — o número sequencial vem do banco
 * (`_produto_acabado_ref_next`). Espelha `fn_produto_acabado_ref()`:
 *   não-acessório: 2 letras do grupo + 1 da categoria + 2 da subcategoria1
 *   acessório:     2 letras do grupo + 3 da categoria
 */
export function previewRefProduto(grupo: string, categoria: string, sub1: string | null, acessorio: boolean): string {
  if (acessorio) {
    return norm3(grupo).slice(0, 2) + norm3(categoria);
  }
  return norm3(grupo).slice(0, 2) + norm3(categoria).slice(0, 1) + norm3(sub1).slice(0, 2);
}

/**
 * Preview da SIGLA do número da OC — o contador sequencial + '-' vem do banco
 * (`fn_oc_p_acabado_numero`). Fornecedor sem letra alfabética alguma → 'FOR'.
 * Espelha o trigger: 3 letras do fornecedor + (1 grupo + 2 categoria | 'ACE').
 */
export function previewNumeroOc(fornecedor: string, grupo: string, categoria: string, acessorio: boolean): string {
  let sig = norm3(fornecedor);
  if (sig === "") sig = "FOR";
  if (acessorio) return sig + "ACE";
  return sig + norm3(grupo).slice(0, 1) + norm3(categoria).slice(0, 2);
}
